package main

import (
	_ "embed"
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

func writeHTML(f io.Writer, log io.Writer) {
	var encoder = json.NewEncoder(f)
	encoder.SetIndent("", "\t")
	fmt.Fprintln(f, "<!DOCTYPE html>")
	fmt.Fprint(f, `<html lang="en">`, "\n")
	head := strings.Replace(htmlHead, "</head>", "<style>\n"+stylesCSS+"\n</style>\n</head>", 1)
	fmt.Fprintln(f, head)
	fmt.Fprintln(f, "<body>")
	fmt.Fprintln(f, `<script type="application/json" id="importedCommodities">`)
	if err := encoder.Encode(coin.Commodities); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintln(f, "</script>")
	fmt.Fprintf(log, "Commodities: %d\n", len(coin.Commodities))
	fmt.Fprintln(f, `<script type="application/json" id="importedPrices">`)
	if err := encoder.Encode(coin.Prices); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintln(f, "</script>")
	fmt.Fprintf(log, "Prices: %d\n", len(coin.Prices))
	fmt.Fprintln(f, `<script type="application/json" id="importedAccounts">`)
	if err := encoder.Encode(coin.AccountsByName); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintln(f, "</script>")
	fmt.Fprintf(log, "Accounts: %d\n", len(coin.AccountsByName))
	fmt.Fprintln(f, `<script type="application/json" id="importedTransactions">`)
	if err := encoder.Encode(coin.Transactions); err != nil {
		fmt.Fprint(log, err.Error())
	}
	fmt.Fprintln(f, "</script>")
	fmt.Fprintf(log, "Transactions: %d\n", len(coin.Transactions))

	fmt.Fprintln(f, htmlBody)
	fmt.Fprintln(f, "<script>")
	fmt.Fprintln(f, appJS)
	fmt.Fprintln(f, "</script>")
	fmt.Fprintln(f, "</body>\n</html>")
}
