package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"

	"github.com/mkobetic/coin/internal/coin"
	"github.com/mkobetic/coin/internal/gnucash"
)

const usage = `Usage: gc2coin [flags]

Converts GnuCash XML database (v2) to a coin transactions.

Flags:`

var (
	gnucashDB = flag.String("gnucashdb", os.Getenv("GNUCASHDB"), "path to the database")
	yearly    = flag.Bool("y", false, "split transactions into separate files by year (requires COINDB directory)")
	ledger    = flag.Bool("l", false, "write ledger friendly format")
)

func init() {
	flag.Usage = func() {
		w := flag.CommandLine.Output()
		fmt.Fprintln(w, usage)
		flag.PrintDefaults()
	}
}

func next(outDir, fn string, stdout io.Writer) (io.Writer, func()) {
	if outDir == "" {
		return stdout, func() {}
	}
	fn = filepath.Join(outDir, fn)
	f, err := os.Create(fn)
	if err != nil {
		panic(err)
	}
	return f, func() { f.Close() }
}

func main() {
	flag.Parse()
	if len(*gnucashDB) == 0 {
		fmt.Println("missing gnucash db filename")
		flag.Usage()
		os.Exit(1)
	}
	if *yearly && coin.DB == "" {
		fmt.Println("-y requires $COINDB set")
		flag.Usage()
		os.Exit(1)
	}
	gnucash.Load(*gnucashDB)
	export(coin.DB, *yearly, *ledger, os.Stdout)
}

func export(outDir string, yearly, ledger bool, stdout io.Writer) {
	f, done := next(outDir, coin.CommoditiesFilename, stdout)
	coin.CommoditiesDo(func(c *coin.Commodity) {
		if c.Name == "template" {
			return
		}
		err := c.Write(f, ledger)
		if err != nil {
			panic(err)
		}
		_, err = io.WriteString(f, "\n")
		if err != nil {
			panic(err)
		}
	})
	done()

	// Assume prices are sorted by date
	if len(coin.Prices) > 0 {
		var year int
		if yearly {
			year = coin.Prices[0].Time.Year()
			f, done = next(outDir, strconv.Itoa(year)+coin.PricesExtension, stdout)
		} else {
			f, done = next(outDir, coin.PricesFilename, stdout)
		}
		for _, p := range coin.Prices {
			if yearly && p.Time.Year() != year {
				done()
				year = p.Time.Year()
				f, done = next(outDir, strconv.Itoa(year)+coin.PricesExtension, stdout)
			}
			err := p.Write(f, ledger)
			if err != nil {
				panic(err)
			}
		}
		done()
	}

	f, done = next(outDir, coin.AccountsFilename, stdout)
	coin.AccountsDo(func(a *coin.Account) {
		err := a.Write(f, ledger)
		if err != nil {
			panic(err)
		}
		_, err = io.WriteString(f, "\n")
		if err != nil {
			panic(err)
		}
	})
	done()

	if len(coin.Transactions) > 0 {
		var year int
		if yearly {
			year = coin.Transactions[0].Posted.Year()
			f, done = next(outDir, strconv.Itoa(year)+coin.TransactionsExtension, stdout)
		} else {
			f, done = next(outDir, coin.TransactionsFilename, stdout)
		}
		for _, p := range coin.Transactions {
			if yearly && p.Posted.Year() != year {
				done()
				year = p.Posted.Year()
				f, done = next(outDir, strconv.Itoa(year)+coin.TransactionsExtension, stdout)
			}
			err := p.Write(f, ledger, false)
			if err != nil {
				panic(err)
			}
			_, err = io.WriteString(f, "\n")
			if err != nil {
				panic(err)
			}
		}
		done()
	}
}
