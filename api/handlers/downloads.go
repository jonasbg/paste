package handlers

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const defaultLeaseGracePeriod = 60 * time.Second

// downloadMeta persists the allowed and completed download counts for a stored file.
// MaxDownloads == 0 means unlimited (until retention expiry).
type downloadMeta struct {
	MaxDownloads int `json:"max_downloads"`
	Downloads    int `json:"downloads"`
}

// downloadLease tracks an in-flight or awaiting-ack download slot so that
// interrupted transfers can be retried without losing the file, while still
// bounding concurrent downloads to MaxDownloads.
type downloadLease struct {
	token      string
	filePath   string
	fileSize   int64
	streaming  bool
	streamDone bool
	timer      *time.Timer
}

// DownloadStore manages per-file download limits using companion .meta files
// and in-memory leases for active/awaiting-ack downloads. All mutations are
// serialized through mu so concurrent downloads cannot race past the limit.
type DownloadStore struct {
	mu           sync.Mutex
	leases       map[string]*downloadLease
	activeByFile map[string]int
	gracePeriod  time.Duration
}

func NewDownloadStore() *DownloadStore {
	return &DownloadStore{
		leases:       make(map[string]*downloadLease),
		activeByFile: make(map[string]int),
		gracePeriod:  defaultLeaseGracePeriod,
	}
}

func metaPath(filePath string) string {
	return filePath + ".meta"
}

func generateLeaseToken() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic("crypto/rand failed: " + err.Error())
	}
	return hex.EncodeToString(b)
}

// Init writes the initial download limit metadata for a newly uploaded file.
// maxDownloads == 0 represents unlimited downloads until retention expiry.
func (s *DownloadStore) Init(filePath string, maxDownloads int) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	return writeMetaAtomic(metaPath(filePath), downloadMeta{
		MaxDownloads: maxDownloads,
		Downloads:    0,
	})
}

// Peek returns the configured maxDownloads, remaining downloads (-1 for unlimited),
// and whether the file is still downloadable. Active in-flight leases are counted
// against remaining slots so callers see accurate availability.
func (s *DownloadStore) Peek(filePath string) (maxDownloads int, remaining int, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	meta := readMetaOrDefault(metaPath(filePath))
	if meta.MaxDownloads == 0 {
		return 0, -1, true
	}
	rem := meta.MaxDownloads - meta.Downloads - s.activeByFile[filePath]
	if rem <= 0 {
		return meta.MaxDownloads, 0, false
	}
	return meta.MaxDownloads, rem, true
}

// Reserve claims a download slot in memory before streaming begins.
// Returns (leaseToken, remainingAfterThis, maxDownloads, allowed).
func (s *DownloadStore) Reserve(filePath string, fileSize int64) (leaseToken string, remaining int, maxDownloads int, allowed bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	meta := readMetaOrDefault(metaPath(filePath))
	if meta.MaxDownloads > 0 && meta.Downloads+s.activeByFile[filePath] >= meta.MaxDownloads {
		return "", 0, meta.MaxDownloads, false
	}

	token := generateLeaseToken()
	s.leases[token] = &downloadLease{
		token:     token,
		filePath:  filePath,
		fileSize:  fileSize,
		streaming: true,
	}
	s.activeByFile[filePath]++

	if meta.MaxDownloads == 0 {
		return token, -1, 0, true
	}
	rem := meta.MaxDownloads - meta.Downloads - s.activeByFile[filePath]
	if rem < 0 {
		rem = 0
	}
	return token, rem, meta.MaxDownloads, true
}

// ReuseLease lets a client retry a download under an existing lease (e.g. when
// a reverse proxy buffered the response and the browser connection dropped
// before receiving the last chunk) without consuming an additional slot.
func (s *DownloadStore) ReuseLease(leaseToken, filePath string) (remaining int, maxDownloads int, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	lease, exists := s.leases[leaseToken]
	if !exists || lease.filePath != filePath || lease.streaming {
		return 0, 0, false
	}
	if lease.timer != nil {
		lease.timer.Stop()
		lease.timer = nil
	}
	lease.streaming = true
	lease.streamDone = false

	meta := readMetaOrDefault(metaPath(filePath))
	if meta.MaxDownloads == 0 {
		return -1, 0, true
	}
	rem := meta.MaxDownloads - meta.Downloads - s.activeByFile[filePath]
	if rem < 0 {
		rem = 0
	}
	return rem, meta.MaxDownloads, true
}

// Release cancels an uncommitted lease (e.g. when a download stream aborts
// mid-transfer) so the slot is immediately available for retry.
func (s *DownloadStore) Release(leaseToken string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	lease, exists := s.leases[leaseToken]
	if !exists {
		return
	}
	if lease.timer != nil {
		lease.timer.Stop()
	}
	delete(s.leases, leaseToken)
	s.decrementActiveLocked(lease.filePath)
}

// MarkStreamComplete transitions an ack-mode lease into the post-stream grace
// window. If the client does not ack (or retry) before gracePeriod elapses,
// the slot is automatically committed so a client skipping ack cannot bypass
// MaxDownloads.
func (s *DownloadStore) MarkStreamComplete(leaseToken string, onExhausted func(filePath string, fileSize int64)) {
	s.mu.Lock()
	defer s.mu.Unlock()

	lease, exists := s.leases[leaseToken]
	if !exists {
		return
	}
	lease.streaming = false
	lease.streamDone = true
	if lease.timer != nil {
		lease.timer.Stop()
	}
	grace := s.gracePeriod
	if grace <= 0 {
		grace = defaultLeaseGracePeriod
	}
	lease.timer = time.AfterFunc(grace, func() {
		_, _, exhausted, filePath, fileSize, ok := s.commitInternal(leaseToken, "")
		if ok && exhausted && onExhausted != nil {
			onExhausted(filePath, fileSize)
		}
	})
}

// Commit finalizes a leased download slot, persisting the incremented download
// count. When expectedFilePath is non-empty, the lease must match that file.
// When exhausted is true, the caller should remove the file from disk.
func (s *DownloadStore) Commit(leaseToken, expectedFilePath string) (remaining int, maxDownloads int, exhausted bool, filePath string, fileSize int64, ok bool) {
	return s.commitInternal(leaseToken, expectedFilePath)
}

func (s *DownloadStore) commitInternal(leaseToken, expectedFilePath string) (remaining int, maxDownloads int, exhausted bool, filePath string, fileSize int64, ok bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	lease, exists := s.leases[leaseToken]
	if !exists {
		return 0, 0, false, "", 0, false
	}
	if expectedFilePath != "" && lease.filePath != expectedFilePath {
		return 0, 0, false, "", 0, false
	}
	if lease.timer != nil {
		lease.timer.Stop()
	}
	filePath = lease.filePath
	fileSize = lease.fileSize
	delete(s.leases, leaseToken)
	s.decrementActiveLocked(filePath)

	mp := metaPath(filePath)
	meta := readMetaOrDefault(mp)

	if meta.MaxDownloads == 0 {
		meta.Downloads++
		_ = writeMetaAtomic(mp, meta)
		return -1, 0, false, filePath, fileSize, true
	}

	meta.Downloads++
	rem := meta.MaxDownloads - meta.Downloads
	if rem <= 0 {
		return 0, meta.MaxDownloads, true, filePath, fileSize, true
	}

	_ = writeMetaAtomic(mp, meta)
	// Report remaining available slots including any other active leases.
	avail := rem - s.activeByFile[filePath]
	if avail < 0 {
		avail = 0
	}
	return avail, meta.MaxDownloads, false, filePath, fileSize, true
}

func (s *DownloadStore) decrementActiveLocked(filePath string) {
	if s.activeByFile[filePath] > 1 {
		s.activeByFile[filePath]--
	} else {
		delete(s.activeByFile, filePath)
	}
}

// Consume records one download attempt immediately without a lease.
func (s *DownloadStore) Consume(filePath string) (remaining int, maxDownloads int, exhausted bool, allowed bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	mp := metaPath(filePath)
	meta := readMetaOrDefault(mp)

	if meta.MaxDownloads == 0 {
		meta.Downloads++
		_ = writeMetaAtomic(mp, meta)
		return -1, 0, false, true
	}

	if meta.Downloads+s.activeByFile[filePath] >= meta.MaxDownloads {
		return 0, meta.MaxDownloads, true, false
	}

	meta.Downloads++
	rem := meta.MaxDownloads - meta.Downloads
	if rem <= 0 {
		return 0, meta.MaxDownloads, true, true
	}

	_ = writeMetaAtomic(mp, meta)
	return rem, meta.MaxDownloads, false, true
}

// RemoveMeta deletes the companion .meta file if present.
func (s *DownloadStore) RemoveMeta(filePath string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	_ = os.Remove(metaPath(filePath))
}

func deleteExhaustedFile(filePath string, fileSize int64, downloads *DownloadStore, limiter *UploadLimiter) {
	if err := os.Remove(filePath); err != nil && !errors.Is(err, fs.ErrNotExist) {
		log.Printf("Error: Failed to remove exhausted file: %v", err)
	}
	if downloads != nil {
		downloads.RemoveMeta(filePath)
	}
	if limiter != nil {
		limiter.RecordDeleted(fileSize)
	}
}

func readMetaOrDefault(path string) downloadMeta {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			// Legacy files without sidecar metadata default to single download.
			return downloadMeta{MaxDownloads: 1, Downloads: 0}
		}
		return downloadMeta{MaxDownloads: 1, Downloads: 0}
	}
	var m downloadMeta
	if err := json.Unmarshal(data, &m); err != nil || m.MaxDownloads < 0 || m.Downloads < 0 {
		return downloadMeta{MaxDownloads: 1, Downloads: 0}
	}
	return m
}

func writeMetaAtomic(path string, meta downloadMeta) error {
	data, err := json.Marshal(meta)
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".meta-*.tmp")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	if _, err := tmp.Write(data); err != nil {
		tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	return nil
}
