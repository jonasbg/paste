package web

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
	"github.com/jonasbg/paste/m/v2/handlers"
)

func TestRendererPagesAndStatic(t *testing.T) {
	gin.SetMode(gin.TestMode)
	if err := handlers.InitConfig(); err != nil {
		t.Fatal(err)
	}

	staticDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(staticDir, "hello.txt"), []byte("ok"), 0644); err != nil {
		t.Fatal(err)
	}

	renderer, err := NewRenderer(staticDir)
	if err != nil {
		t.Fatalf("NewRenderer failed: %v", err)
	}

	r := gin.New()
	r.Use(renderer.Middleware())

	// Home page (English default)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `/js/home.js`) || !strings.Contains(w.Body.String(), `app-bootstrap`) {
		t.Fatalf("home render failed: status=%d", w.Code)
	}

	// Home page (Norwegian via Accept-Language)
	wNo := httptest.NewRecorder()
	reqNo := httptest.NewRequest(http.MethodGet, "/", nil)
	reqNo.Header.Set("Accept-Language", "nb-NO,nb;q=0.9,en;q=0.8")
	r.ServeHTTP(wNo, reqNo)
	if wNo.Code != http.StatusOK || !strings.Contains(wNo.Body.String(), `lang="no"`) || !strings.Contains(wNo.Body.String(), `filer sikkert`) {
		t.Fatalf("no locale render failed: status=%d", wNo.Code)
	}

	// Download page
	wDl := httptest.NewRecorder()
	reqDl := httptest.NewRequest(http.MethodGet, "/0123456789abcdef0123456789abcdef", nil)
	r.ServeHTTP(wDl, reqDl)
	if wDl.Code != http.StatusOK || !strings.Contains(wDl.Body.String(), `/js/download.js`) || !strings.Contains(wDl.Body.String(), `0123456789abcdef0123456789abcdef`) {
		t.Fatalf("download render failed: status=%d", wDl.Code)
	}

	// Static file served directly
	wStatic := httptest.NewRecorder()
	r.ServeHTTP(wStatic, httptest.NewRequest(http.MethodGet, "/hello.txt", nil))
	if wStatic.Code != http.StatusOK || wStatic.Body.String() != "ok" {
		t.Fatalf("static file failed: status=%d body=%q", wStatic.Code, wStatic.Body.String())
	}

	// Unknown /api/* returns 404 JSON, never HTML
	wApi := httptest.NewRecorder()
	r.ServeHTTP(wApi, httptest.NewRequest(http.MethodGet, "/api/does-not-exist", nil))
	if wApi.Code != http.StatusNotFound || !strings.Contains(wApi.Header().Get("Content-Type"), "application/json") {
		t.Fatalf("api 404 failed: status=%d ct=%q", wApi.Code, wApi.Header().Get("Content-Type"))
	}
}
