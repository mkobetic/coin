// Command gen2coin generates a journal sample based on a specified time range and a set of internal rules.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"math/rand"
	"os"
	"path/filepath"
	"sort"
	"time"

	"github.com/mkobetic/coin/internal/check"
	"github.com/mkobetic/coin/internal/coin"
)

var (
	begin, end                            coin.Date
	byYear, byMonth, asJson, withBalances bool
	rnd                                   = rand.New(rand.NewSource(time.Now().Unix()))
)

const usage = `Usage: gen2coin [flags] [directory path]

Generates a journal sample based on internally defined rules.
If directory path is absent, output transactions to stdout.
Otherwise generates accounts, commodities and transactions files as directed.

Flags:`

func init() {
	flag.Var(&begin, "b", "begin journal on or after this date (default: -3 months)")
	flag.Var(&end, "e", "end journal on or before this date (default: today)")
	flag.BoolVar(&byYear, "y", false, "split journal into multiple files by year")
	flag.BoolVar(&byMonth, "m", false, "split journal into multiple files by month")
	flag.BoolVar(&asJson, "j", false, "dump transactions only as JSON to Stdout")
	flag.BoolVar(&withBalances, "wb", false, "include balances on postings")

	flag.Usage = func() {
		w := flag.CommandLine.Output()
		fmt.Fprintln(w, usage)
		flag.PrintDefaults()
	}
}

func main() {
	flag.Parse()
	var dir string
	if len(flag.Args()) > 0 {
		dir = flag.Arg(0)
		fi, err := os.Stat(dir)
		check.NoError(err, "stating path %s", dir)
		check.If(fi.IsDir(), "%s is not a directory", dir)
	}
	end := end.Time
	if end.IsZero() {
		end = time.Now()
	}
	begin := begin.Time
	if begin.IsZero() {
		begin = end.AddDate(0, -3, 0)
	}
	transactions := generate(begin, end, withBalances)
	writeJournal(dir, transactions, byYear, byMonth, asJson, os.Stdout)
}

func generate(begin, end time.Time, withBalances bool) samples {
	var transactions samples
	for _, r := range personal() {
		transactions = append(transactions, r.generateTransactions(begin, end)...)
	}
	sort.Stable(transactions)
	for _, s := range transactions {
		s.generatePostings(s.Transaction)
	}

	if withBalances {
		for _, a := range coin.AccountsByName {
			a.CheckPostings()
		}
	}
	return transactions
}

func writeJournal(dir string, transactions samples, byYear, byMonth, asJson bool, stdout io.Writer) {
	if dir == "" { // just dump everything into stdout
		if asJson {
			encoder := json.NewEncoder(stdout)
			encoder.SetIndent("", "\t")
			check.NoError(encoder.Encode(transactions), "encoding transactions as JSON")
		} else {
			for _, t := range transactions {
				check.NoError(t.Write(stdout, false, false), "writing transaction")
				fmt.Fprintln(stdout)
			}
		}
		return
	}

	w, err := os.Create(filepath.Join(dir, "commodities.coin"))
	check.NoError(err, "opening commodities file")
	for n, c := range coin.Commodities {
		check.NoError(c.Write(w, false), "writing commodity %s", n)
		_, err = fmt.Fprintln(w, "")
		check.NoError(err, "writing newline")
	}
	check.NoError(w.Close(), "closing commodities file")
	w, err = os.Create(filepath.Join(dir, "accounts.coin"))
	check.NoError(err, "opening accounts file")
	for n, a := range coin.AccountsByName {
		check.NoError(a.Write(w, false), "writing account %s", n)
		_, err = fmt.Fprintln(w, "")
		check.NoError(err, "writing newline")
	}
	check.NoError(w.Close(), "closing accounts file")

	labeler := func(t time.Time) string { return "transactions" }
	if byYear {
		labeler = func(t time.Time) string { return t.Format("2006") }
	}
	if byMonth {
		labeler = func(t time.Time) string { return t.Format("2006-01") }
	}

	for label, batch := range batchesByLabel(transactions, labeler) {
		w, err = os.Create(filepath.Join(dir, label+".coin"))
		check.NoError(err, "opening transaction file %s.coin", label)
		for _, t := range batch {
			check.NoError(t.Write(w, false, false), "writing transaction")
			fmt.Fprintln(w)
		}
		check.NoError(w.Close(), "closing transaction file %s.coin", label)
	}
}

func batchesByLabel(transactions samples, labeler func(t time.Time) string) map[string]samples {
	batches := make(map[string]samples)
	if len(transactions) == 0 {
		return batches
	}
	var batch samples
	previous := labeler(transactions[0].Posted)
	for _, t := range transactions {
		next := labeler(t.Posted)
		if previous == next {
			batch = append(batch, t)
		} else {
			batches[previous] = batch
			previous = next
			batch = samples{t}
		}
	}
	// add the last batch
	batches[previous] = batch
	return batches
}
