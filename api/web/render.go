package web

import (
	"bytes"
	"embed"
	"encoding/json"
	"html/template"
	"log"
	"mime"
	"net/http"
	"os"
	pathpkg "path"
	"path/filepath"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/jonasbg/paste/m/v2/handlers"
)

//go:embed templates/*.html
var templateFS embed.FS

type Renderer struct {
	homeTmpl     *template.Template
	downloadTmpl *template.Template
	staticDir    string
}

type bootstrapPayload struct {
	Config   handlers.Config   `json:"config"`
	Locale   string            `json:"locale"`
	Messages map[string]string `json:"messages"`
	FileID   string            `json:"fileId,omitempty"`
}

type pageData struct {
	Locale        string
	FileID        string
	Config        handlers.Config
	BootstrapJSON template.JS
	ScriptSrc     string
	T             func(key string, args ...string) string
}

func NewRenderer(staticDir string) (*Renderer, error) {
	homeTmpl, err := template.ParseFS(templateFS, "templates/base.html", "templates/home.html")
	if err != nil {
		return nil, err
	}
	downloadTmpl, err := template.ParseFS(templateFS, "templates/base.html", "templates/download.html")
	if err != nil {
		return nil, err
	}
	return &Renderer{
		homeTmpl:     homeTmpl,
		downloadTmpl: downloadTmpl,
		staticDir:    filepath.Clean(staticDir),
	}, nil
}

// Middleware serves static files from staticDir when present, and renders the
// Go HTML templates for "/" (upload) and "/:id" (download). Unknown /api/*
// routes are never masked with HTML.
func (r *Renderer) Middleware() gin.HandlerFunc {
	fileserver := http.FileServer(http.Dir(r.staticDir))

	return func(c *gin.Context) {
		reqPath := c.Request.URL.Path

		if reqPath == "/api" || strings.HasPrefix(reqPath, "/api/") {
			c.JSON(http.StatusNotFound, gin.H{"error": "Not found"})
			c.Abort()
			return
		}

		if c.Request.Method != http.MethodGet && c.Request.Method != http.MethodHead {
			c.Status(http.StatusNotFound)
			c.Abort()
			return
		}

		// Serve static asset if it exists in staticDir (skip root "/").
		if reqPath != "/" {
			rel := strings.TrimPrefix(pathpkg.Clean("/"+reqPath), "/")
			full := filepath.Join(r.staticDir, filepath.FromSlash(rel))
			if info, err := os.Stat(full); err == nil && !info.IsDir() {
				if ext := filepath.Ext(reqPath); ext != "" {
					if ext == ".wasm" {
						c.Header("Content-Type", "application/wasm")
					} else if ext == ".js" || ext == ".mjs" {
						c.Header("Content-Type", "application/javascript; charset=utf-8")
					} else if mt := mime.TypeByExtension(ext); mt != "" {
						c.Header("Content-Type", mt)
					}
				}
				fileserver.ServeHTTP(c.Writer, c.Request)
				c.Abort()
				return
			}
		}

		// Render Go HTML template: "/" -> home, "/{fileId}" -> download.
		trimmed := strings.TrimPrefix(reqPath, "/")
		fileID := strings.SplitN(trimmed, "/", 2)[0]
		if fileID == "" {
			r.renderPage(c, r.homeTmpl, "", "/js/home.js")
		} else {
			r.renderPage(c, r.downloadTmpl, fileID, "/js/download.js")
		}
		c.Abort()
	}
}

func (r *Renderer) renderPage(c *gin.Context, tmpl *template.Template, fileID, scriptSrc string) {
	locale := DetectLocale(c.Request)
	payload := bootstrapPayload{
		Config:   handlers.GlobalConfig,
		Locale:   locale,
		Messages: Messages(locale),
		FileID:   fileID,
	}
	rawJSON, err := json.Marshal(payload)
	if err != nil {
		log.Printf("Error marshaling bootstrap JSON: %v", err)
		c.String(http.StatusInternalServerError, "Internal server error")
		return
	}
	// Prevent premature </script> termination inside JSON data block.
	safeJSON := bytes.ReplaceAll(rawJSON, []byte("</"), []byte("<\\/"))

	data := pageData{
		Locale:        locale,
		FileID:        fileID,
		Config:        handlers.GlobalConfig,
		BootstrapJSON: template.JS(safeJSON),
		ScriptSrc:     scriptSrc,
		T: func(key string, args ...string) string {
			return Translate(locale, key, args...)
		},
	}

	var buf bytes.Buffer
	if err := tmpl.ExecuteTemplate(&buf, "base", data); err != nil {
		log.Printf("Error rendering template: %v", err)
		c.String(http.StatusInternalServerError, "Internal server error")
		return
	}

	c.Header("Content-Type", "text/html; charset=utf-8")
	c.Header("Cache-Control", "no-cache")
	c.Status(http.StatusOK)
	if c.Request.Method != http.MethodHead {
		_, _ = c.Writer.Write(buf.Bytes())
	}
}
