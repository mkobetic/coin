package main

import (
	"fmt"
	"io"
	"os"
	"path"

	"github.com/mkobetic/coin/internal/check"
	"github.com/mkobetic/coin/internal/coin"
)

func init() {
	(&cmdFormat{}).newCommand("format", "fmt", "f")
}

type cmdFormat struct {
	flagsWithUsage
	commodities bool
	accounts    bool
	prices      bool
	ledger      bool
	replace     bool
	trimWS      bool
	thousandSep bool
}

func (*cmdFormat) newCommand(names ...string) command {
	var cmd cmdFormat
	cmd.FlagSet = newCommand(&cmd, names...)
	setUsage(cmd.FlagSet, `(format|fmt|f) [flags] files...

Output transactions (or commodities/accounts/prices) sorted and in the standard format.`)
	cmd.BoolVar(&cmd.commodities, "c", false, "format commodities instead of transactions")
	cmd.BoolVar(&cmd.accounts, "a", false, "format accounts instead of transactions")
	cmd.BoolVar(&cmd.prices, "p", false, "format prices instead of transactions")
	cmd.BoolVar(&cmd.ledger, "ledger", false, "use ledger compatible format")
	cmd.BoolVar(&cmd.replace, "i", false, "format files in-place")
	cmd.BoolVar(&cmd.trimWS, "t", false, "trim excessive whitespace from descriptions")
	cmd.BoolVar(&cmd.thousandSep, "ts", false, "print amounts with thousand separators")
	return &cmd
}

func (cmd *cmdFormat) init() {
	if cmd.prices {
		coin.LoadPrices()
		coin.ResolvePrices()
		return
	}
	coin.LoadFile(coin.CommoditiesFile)
	if cmd.commodities {
		return
	}
	coin.LoadFile(coin.AccountsFile)
	coin.ResolveAccounts()
}

func (cmd *cmdFormat) execute(f io.Writer) {
	if cmd.commodities {
		coin.CommoditiesDo(func(c *coin.Commodity) {
			check.NoError(c.Write(f, cmd.ledger), "writing commodity")
			fmt.Fprintln(f)
		})
		return
	}
	if cmd.accounts {
		coin.AccountsDo(func(a *coin.Account) {
			if a == coin.Root || a == coin.Unbalanced {
				return
			}
			check.NoError(a.Write(f, cmd.ledger), "writing account")
			fmt.Fprintln(f)
		})
		return
	}
	if cmd.prices {
		for _, p := range coin.Prices {
			check.NoError(p.Write(f, cmd.ledger), "writing price")
		}
		return
	}
	if len(cmd.Args()) == 0 { // for testing
		cmd.writeTransactions(f)
		return
	}
	for _, fn := range cmd.Args() {
		var err error
		var tf *os.File
		coin.LoadFile(fn)
		coin.ResolveTransactions(false)
		if cmd.replace {
			tf, err = os.CreateTemp(path.Dir(fn), path.Base(fn))
			check.NoError(err, "creating temp file")
			f = tf
		}
		cmd.writeTransactions(f)
		if cmd.replace {
			err = tf.Close()
			check.NoError(err, "closing temp file")
			err = os.Remove(fn)
			check.NoError(err, "deleting old file")
			err = os.Rename(tf.Name(), fn)
			check.NoError(err, "renaming temp file")
		}
		coin.DropTransactions()
	}
}

func (cmd *cmdFormat) writeTransactions(f io.Writer) {
	for _, t := range coin.Transactions {
		if cmd.trimWS {
			t.Description = trimWS(t.Description)[0]
			t.Notes = trimWS(t.Notes...)
		}
		check.NoError(t.Write(f, cmd.ledger, cmd.thousandSep), "writing transaction")
		fmt.Fprintln(f)
	}
}
