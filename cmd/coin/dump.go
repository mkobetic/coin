package main

import (
	"encoding/json"
	"io"

	"github.com/mkobetic/coin/internal/check"
	"github.com/mkobetic/coin/internal/coin"
)

func init() {
	(&cmdDump{}).newCommand("dump", "d")
}

type cmdDump struct {
	flagsWithUsage
	commodities  bool
	prices       bool
	accounts     bool
	transactions bool
}

func (*cmdDump) newCommand(names ...string) command {
	var cmd cmdDump
	cmd.FlagSet = newCommand(&cmd, names...)
	setUsage(cmd.FlagSet, `(dump|d) [flags] [files...]

Dump the resolved journal (or selected sections) as JSON.
With no files, loads $COINDB; with file arguments, loads and resolves those files.`)
	cmd.BoolVar(&cmd.commodities, "c", false, "include commodities")
	cmd.BoolVar(&cmd.prices, "p", false, "include prices")
	cmd.BoolVar(&cmd.accounts, "a", false, "include accounts")
	cmd.BoolVar(&cmd.transactions, "t", false, "include transactions")
	return &cmd
}

func (cmd *cmdDump) init() {
	if cmd.NArg() == 0 {
		coin.LoadAll()
		return
	}
	for _, fn := range cmd.Args() {
		coin.LoadFile(fn)
	}
	coin.ResolveAll()
}

type partialJournal struct {
	Commodities  *map[string]*coin.Commodity `json:"commodities,omitempty"`
	Prices       *[]*coin.Price              `json:"prices,omitempty"`
	Accounts     *map[string]*coin.Account   `json:"accounts,omitempty"`
	Transactions *coin.TransactionsByTime    `json:"transactions,omitempty"`
}

func (cmd *cmdDump) execute(f io.Writer) {
	j := coin.CurrentJournal()
	enc := json.NewEncoder(f)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "\t")

	selected := 0
	for _, flag := range []bool{cmd.commodities, cmd.prices, cmd.accounts, cmd.transactions} {
		if flag {
			selected++
		}
	}

	var payload any
	switch selected {
	case 0:
		payload = j
	case 1:
		switch {
		case cmd.commodities:
			payload = j.Commodities
		case cmd.prices:
			payload = j.Prices
		case cmd.accounts:
			payload = j.Accounts
		case cmd.transactions:
			payload = j.Transactions
		}
	default:
		var part partialJournal
		if cmd.commodities {
			part.Commodities = &j.Commodities
		}
		if cmd.prices {
			part.Prices = &j.Prices
		}
		if cmd.accounts {
			part.Accounts = &j.Accounts
		}
		if cmd.transactions {
			part.Transactions = &j.Transactions
		}
		payload = part
	}

	check.NoError(enc.Encode(payload), "encoding journal JSON")
}
