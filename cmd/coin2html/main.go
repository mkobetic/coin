package main

import (
	"compress/gzip"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/mkobetic/coin"
)

//go:generate npm --prefix js run build

//go:embed js/head.html
var htmlHead string

//go:embed js/styles.css
var stylesCSS string

//go:embed js/body.html
var htmlBody string

//go:embed js/dist/app.js
var appJS string

func main() {
	coin.LoadAll()
	writeHTML(os.Stdout, os.Stderr)
	os.Stdout.Close()
}

func writeCompressedJSON(f io.Writer, id string, v any) error {
	if _, err := fmt.Fprintf(f, `<script type="application/json" data-encoding="gzip+base64" id="%s">`+"\n", id); err != nil {
		return err
	}
	b64 := base64.NewEncoder(base64.StdEncoding, f)
	gz, err := gzip.NewWriterLevel(b64, gzip.BestCompression)
	if err != nil {
		return err
	}
	if err := json.NewEncoder(gz).Encode(v); err != nil {
		return err
	}
	if err := gz.Close(); err != nil {
		return err
	}
	if err := b64.Close(); err != nil {
		return err
	}
	_, err = fmt.Fprintln(f, "\n</script>")
	return err
}

func writeHTML(f io.Writer, log io.Writer) {
	fmt.Fprintln(f, "<!DOCTYPE html>")
	fmt.Fprint(f, `<html lang="en">`, "\n")
	head := strings.Replace(htmlHead, "</head>", "<style>\n"+stylesCSS+"\n</style>\n</head>", 1)
	fmt.Fprintln(f, head)
	fmt.Fprintln(f, "<body>")
	if err := writeCompressedJSON(f, "importedCommodities", coin.Commodities); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintf(log, "Commodities: %d\n", len(coin.Commodities))
	if err := writeCompressedJSON(f, "importedPrices", coin.Prices); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintf(log, "Prices: %d\n", len(coin.Prices))
	if err := writeCompressedJSON(f, "importedAccounts", coin.AccountsByName); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintf(log, "Accounts: %d\n", len(coin.AccountsByName))
	if err := writeCompressedJSON(f, "importedTransactions", coin.Transactions); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintf(log, "Transactions: %d\n", len(coin.Transactions))

	fmt.Fprintln(f, htmlBody)
	fmt.Fprintln(f, "<script>")
	fmt.Fprintln(f, appJS)
	fmt.Fprintln(f, "</script>")
	fmt.Fprintln(f, "</body>\n</html>")
}
