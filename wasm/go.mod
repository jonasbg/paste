module paste-wasm

go 1.27

require (
	github.com/jonasbg/paste/crypto v0.0.0
	golang.org/x/crypto v0.58.0
)

require golang.org/x/sys v0.49.0 // indirect

replace github.com/jonasbg/paste/crypto => ../crypto
