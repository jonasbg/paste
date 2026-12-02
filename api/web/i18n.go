package web

import (
	"net/http"
	"strings"
)

var translations = map[string]map[string]string{
	"en": {
		"common.retry":                      "Try again",
		"common.cancel":                     "Cancel",
		"common.or":                         "or",
		"common.copy":                       "Copy",
		"common.copied":                     "Copied",
		"common.error":                      "Error",
		"common.download":                   "Download",
		"common.loadingShort":               "Loading...",
		"common.remaining":                  "left",
		"home.titleBefore":                  "We ",
		"home.titleLink":                    "share",
		"home.titleAfter":                   " files securely",
		"home.description":                  "Share files securely with end-to-end encryption. Files are encrypted in your browser before they're uploaded, and only decrypted when the recipient downloads them.",
		"upload.dropzoneAria":               "Choose a file to upload",
		"upload.dropPrimary":                "Click here to choose a file — or drag and drop to upload",
		"upload.maxFileSize":                "Maximum file size {size}",
		"upload.uploadNow":                  "Upload",
		"upload.removeFile":                 "Remove file",
		"upload.fileTooLarge":               "The file is too large. Maximum file size is {size}.",
		"upload.downloadsAllowed":           "Downloads allowed",
		"upload.unlimited":                  "Unlimited",
		"upload.custom":                     "Custom",
		"paste.reading":                     "Reading clipboard...",
		"paste.denied":                      "Access denied",
		"paste.empty":                       "Clipboard is empty",
		"paste.idle":                        "Paste from clipboard",
		"passphrase.hint":                   "Enter the sharing code you received to download the file.",
		"passphrase.placeholder":            "Enter your sharing code",
		"passphrase.findFile":               "Find file",
		"passphrase.invalidCode":            "Invalid sharing code or the file doesn't exist. Try again.",
		"preview.title":                     "Preview",
		"preview.image":                     "Image",
		"preview.text":                      "Text",
		"preview.loadingImage":              "Loading image preview...",
		"preview.loadingText":               "Loading text preview...",
		"preview.copyAria":                  "Copy text",
		"preview.emptyTextFile":             "This text file is empty.",
		"preview.truncated":                 "The preview is truncated. Download the file to see the full content.",
		"preview.imageAlt":                  "Preview of {filename}",
		"preview.textOnlyLimit":             "Preview is only available for text files up to {limit}.",
		"preview.textLoadError":             "Could not load the text file preview.",
		"preview.imageOnlyLimit":            "Preview is only available for image files up to {limit}.",
		"preview.imageLoadError":            "Could not load the image file preview.",
		"download.completeTitle":            "Download complete",
		"download.downloadingAria":          "Downloading...",
		"download.fileDeleted":              "The file has been deleted from the server.",
		"download.remainingOne":             "1 download left",
		"download.remainingMany":            "{count} downloads left",
		"download.unlimited":                "Unlimited downloads",
		"download.downloadedRemainingOne":   "Downloaded — 1 download remaining on the server.",
		"download.downloadedRemainingMany":  "Downloaded — {count} downloads remaining on the server.",
		"download.downloadedUnlimited":      "Downloaded — file remains available until expiry.",
		"download.downloadAgain":            "Download again",
		"download.qrTitle":                  "Open on your phone",
		"download.qrSubtitle":               "Scan this QR code with your phone camera to download directly — encryption key included.",
		"dl.titleLink":                      "Secure",
		"dl.titleAfter":                     " file sharing",
		"dl.description":                    "Welcome to our secure file sharing service. Here you can safely download files that have been shared with you. All files are end-to-end encrypted. After a successful download, the file is automatically deleted from our servers.",
		"dl.metadataError":                  "Could not fetch file information. Check that the key is correct, or that the file hasn't been deleted.",
		"dl.decryptError":                   "Could not decrypt the file - the file may be corrupted or unavailable.",
		"dl.deleteNetworkError":             "The file was downloaded, but could not be confirmed with the server due to a network error.",
		"dl.deleteFailed":                   "The file was downloaded, but could not be deleted from the server.",
		"dl.unavailable":                    "The file does not exist or has already been downloaded.",
		"key.requiredTitle":                 "Decryption key required",
		"key.hint":                          "Paste the full link you received and the key will be extracted automatically. Alternatively, you can paste the decryption key directly.",
		"key.placeholder":                   "Paste the decryption key or the full URL",
		"key.decrypt":                       "Decrypt",
		"key.invalid":                       "Invalid key or URL",
		"loading.fetchingInfo":              "Fetching file information...",
		"share.viaCode":                     "Share via code",
		"share.easierBadge":                 "Easier to share",
		"share.codeHint":                    "A readable code the recipient types in themselves. Slightly lower entropy than a random key.",
		"share.link":                        "Link",
		"share.codeOnly":                    "Code only",
		"share.viaSecureLink":               "Share via secure link",
		"share.higherSecurityBadge":         "Higher security",
		"share.secureHint":                  "Random cryptographic key in the URL. Can't be memorized — share the whole link at once.",
		"share.completeLink":                "Complete link",
		"share.webAddress":                  "Web address",
		"share.key":                         "Key",
		"share.labelCode":                   "Sharing code",
		"share.copiedToast":                 "{label} copied!",
		"service.uploading":                 "Uploading...",
		"service.done":                      "Done!",
		"service.uploadNetworkError":        "Network error during upload",
		"service.uploadUnknownError":        "Unknown upload error",
		"service.connectionAborted":         "The connection was unexpectedly interrupted",
		"service.connectionClosed":          "The connection was closed",
		"service.startingDownload":          "Starting download...",
		"service.downloading":               "Downloading...",
		"service.downloadComplete":          "Download complete",
		"service.metadataFetchError":        "Could not fetch file information",
		"service.fileNotFound":              "The file doesn't exist or has expired",
	},
	"no": {
		"common.retry":                      "Prøv igjen",
		"common.cancel":                     "Avbryt",
		"common.or":                         "eller",
		"common.copy":                       "Kopier",
		"common.copied":                     "Kopiert",
		"common.error":                      "Feil",
		"common.download":                   "Last ned",
		"common.loadingShort":               "Laster...",
		"common.remaining":                  "igjen",
		"home.titleBefore":                  "Vi ",
		"home.titleLink":                    "deler",
		"home.titleAfter":                   " filer sikkert",
		"home.description":                  "Del filer sikkert med ende-til-ende-kryptering. Filene krypteres i nettleseren din før de lastes opp, og dekrypteres først når mottakeren laster dem ned.",
		"upload.dropzoneAria":               "Velg fil for opplasting",
		"upload.dropPrimary":                "Klikk her for å velge fil — eller dra og slipp for å laste opp",
		"upload.maxFileSize":                "Maksimum filstørrelse {size}",
		"upload.uploadNow":                  "Last opp",
		"upload.removeFile":                 "Fjern fil",
		"upload.fileTooLarge":               "Filen er for stor. Maksimal filstørrelse er {size}.",
		"upload.downloadsAllowed":           "Tillatte nedlastinger",
		"upload.unlimited":                  "Ubegrenset",
		"upload.custom":                     "Egendefinert",
		"paste.reading":                     "Leser utklippstavlen...",
		"paste.denied":                      "Tilgang nektet",
		"paste.empty":                       "Utklippstavlen er tom",
		"paste.idle":                        "Lim inn fra utklippstavlen",
		"passphrase.hint":                   "Skriv inn delingskoden du har mottatt for å laste ned filen.",
		"passphrase.placeholder":            "Skriv inn delingskoden din",
		"passphrase.findFile":               "Finn fil",
		"passphrase.invalidCode":            "Ugyldig delingskode eller filen finnes ikke. Prøv igjen.",
		"preview.title":                     "Forhåndsvisning",
		"preview.image":                     "Bilde",
		"preview.text":                      "Tekst",
		"preview.loadingImage":              "Laster bildeforhåndsvisning...",
		"preview.loadingText":               "Laster tekstforhåndsvisning...",
		"preview.copyAria":                  "Kopier tekst",
		"preview.emptyTextFile":             "Denne tekstfilen er tom.",
		"preview.truncated":                 "Forhåndsvisningen er avkortet. Last ned filen for å se hele innholdet.",
		"preview.imageAlt":                  "Forhåndsvisning av {filename}",
		"preview.textOnlyLimit":             "Forhåndsvisning er bare tilgjengelig for tekstfiler opptil {limit}.",
		"preview.textLoadError":             "Kunne ikke laste forhåndsvisning av tekstfilen.",
		"preview.imageOnlyLimit":            "Forhåndsvisning er bare tilgjengelig for bildefiler opptil {limit}.",
		"preview.imageLoadError":            "Kunne ikke laste forhåndsvisning av bildefilen.",
		"download.completeTitle":            "Nedlasting fullført",
		"download.downloadingAria":          "Laster ned...",
		"download.fileDeleted":              "Filen er slettet fra serveren.",
		"download.remainingOne":             "1 nedlasting igjen",
		"download.remainingMany":            "{count} nedlastinger igjen",
		"download.unlimited":                "Ubegrenset antall nedlastinger",
		"download.downloadedRemainingOne":   "Lastet ned — 1 nedlasting gjenstår på serveren.",
		"download.downloadedRemainingMany":  "Lastet ned — {count} nedlastinger gjenstår på serveren.",
		"download.downloadedUnlimited":      "Lastet ned — filen forblir tilgjengelig til den utløper.",
		"download.downloadAgain":            "Last ned igjen",
		"download.qrTitle":                  "Åpne på mobilen",
		"download.qrSubtitle":               "Skann denne QR-koden med mobilkameraet for å laste ned direkte — krypteringsnøkkel inkludert.",
		"dl.titleLink":                      "Sikker",
		"dl.titleAfter":                     " fildeling",
		"dl.description":                    "Velkommen til vår sikre fildelingstjeneste. Her kan du trygt laste ned filer som har blitt delt med deg. Alle filer er ende-til-ende-kryptert. Etter vellykket nedlasting blir filen automatisk slettet fra våre servere.",
		"dl.metadataError":                  "Kunne ikke hente filinformasjon. Sjekk at nøkkelen er riktig, eller at filen ikke er slettet.",
		"dl.decryptError":                   "Kunne ikke dekryptere filen - filen kan være skadet eller utilgjengelig.",
		"dl.deleteNetworkError":             "Filen ble lastet ned, men kunne ikke bekreftes med serveren på grunn av en nettverksfeil.",
		"dl.deleteFailed":                   "Filen ble lastet ned, men kunne ikke slettes fra serveren.",
		"dl.unavailable":                    "Filen finnes ikke eller har allerede blitt lastet ned.",
		"key.requiredTitle":                 "Dekrypteringsnøkkel kreves",
		"key.hint":                          "Lim inn hele lenken du har mottatt, så vil nøkkelen automatisk bli hentet ut. Alternativt kan du lime inn dekrypteringsnøkkelen direkte.",
		"key.placeholder":                   "Lim inn dekrypteringsnøkkel eller hele URL-en",
		"key.decrypt":                       "Dekrypter",
		"key.invalid":                       "Ugyldig nøkkel eller URL",
		"loading.fetchingInfo":              "Henter filinformasjon...",
		"share.viaCode":                     "Del via delingskode",
		"share.easierBadge":                 "Enklere å dele",
		"share.codeHint":                    "En lesbar kode mottakeren skriver inn selv. Litt lavere entropi enn en tilfeldig nøkkel.",
		"share.link":                        "Lenke",
		"share.codeOnly":                    "Kun kode",
		"share.viaSecureLink":               "Del via sikker lenke",
		"share.higherSecurityBadge":         "Høyere sikkerhet",
		"share.secureHint":                  "Tilfeldig kryptografisk nøkkel i URL-en. Kan ikke huskes — del hele lenken på én gang.",
		"share.completeLink":                "Komplett lenke",
		"share.webAddress":                  "Nettadresse",
		"share.key":                         "Nøkkel",
		"share.labelCode":                   "Delingskode",
		"share.copiedToast":                 "{label} kopiert!",
		"service.uploading":                 "Laster opp...",
		"service.done":                      "Ferdig!",
		"service.uploadNetworkError":        "Nettverksfeil under opplasting",
		"service.uploadUnknownError":        "Ukjent opplastingsfeil",
		"service.connectionAborted":         "Tilkoblingen ble uventet avbrutt",
		"service.connectionClosed":          "Tilkoblingen ble lukket",
		"service.startingDownload":          "Starter nedlasting...",
		"service.downloading":               "Laster ned...",
		"service.downloadComplete":          "Nedlasting fullført",
		"service.metadataFetchError":        "Kunne ikke hente filinformasjon",
		"service.fileNotFound":              "Filen finnes ikke eller har utløpt",
	},
}

// DetectLocale selects "no" or "en" based on query param ?lang= or Accept-Language.
func DetectLocale(r *http.Request) string {
	if q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("lang"))); q != "" {
		if q == "no" || q == "nb" || q == "nn" {
			return "no"
		}
		if q == "en" {
			return "en"
		}
	}
	accept := strings.ToLower(r.Header.Get("Accept-Language"))
	for _, part := range strings.Split(accept, ",") {
		tag := strings.TrimSpace(strings.Split(part, ";")[0])
		if strings.HasPrefix(tag, "no") || strings.HasPrefix(tag, "nb") || strings.HasPrefix(tag, "nn") {
			return "no"
		}
		if strings.HasPrefix(tag, "en") {
			return "en"
		}
	}
	return "en"
}

func Messages(locale string) map[string]string {
	if m, ok := translations[locale]; ok {
		return m
	}
	return translations["en"]
}

func Translate(locale, key string, replacements ...string) string {
	msgs := Messages(locale)
	val, ok := msgs[key]
	if !ok {
		val = translations["en"][key]
	}
	for i := 0; i+1 < len(replacements); i += 2 {
		val = strings.ReplaceAll(val, "{"+replacements[i]+"}", replacements[i+1])
	}
	return val
}
