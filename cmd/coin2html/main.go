package main

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"os"

	"github.com/mkobetic/coin"
)

//go:generate npm --prefix js run build

//go:embed js/dist/head.html
var htmlHead string

//go:embed js/dist/body.html
var htmlBody string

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
	fmt.Fprint(f, htmlHead)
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

	fmt.Fprint(f, htmlBody)
	fmt.Fprintln(f, "</body>\n</html>")
}
