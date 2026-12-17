package main

import (
	"flag"
	"fmt"
	"io"
	"math/big"
	"os"
	"path/filepath"
	"sort"
	"time"

	"github.com/aclindsa/ofxgo"
	"github.com/mkobetic/coin/internal/check"
	"github.com/mkobetic/coin/internal/coin"
)

const usage = `Usage: ofx2coin [flags] files...

Converts OFX/QFX files into coin transactions based on a set of rules (see README).

Flags:`

var (
	dumpOFXIDs = flag.Bool("ids", false, "dump accounts with known ofx ids")
	dumpRules  = flag.Bool("rules", false, "dump the loaded account rules (useful for formatting)")
	bmoHack    = flag.Bool("bmo", false, "handle invalid qfx files from Bank of Montreal")
	keepDupes  = flag.Bool("keep-dupes", false, "keep duplicate transactions")
)

func init() {
	flag.Usage = func() {
		w := flag.CommandLine.Output()
		fmt.Fprintln(w, usage)
		flag.PrintDefaults()
	}
}

func main() {
	flag.Parse()
	coin.LoadAll()

	if *dumpOFXIDs {
		writeOFXIDs(os.Stdout)
		return
	}

	var rules *coin.RuleIndex
	fn := filepath.Join(coin.DB, "ofx.rules")
	if _, err := os.Stat(fn); !os.IsNotExist(err) {
		file, err := os.Open(fn)
		check.NoError(err, "Failed to open %s", fn)
		defer file.Close()
		rules, err = coin.ReadRules(file)
		check.NoError(err, "Failed to parse %s", fn)
	}

	if *dumpRules {
		check.NoError(rules.Write(os.Stdout), "writing rules")
		return
	}

	var transactions coin.TransactionsByTime

	for _, fileName := range flag.Args() {
		file, err := os.Open(fileName)
		check.NoError(err, "Failed to open %s", fileName)
		defer file.Close()
		var r io.Reader = file
		if *bmoHack {
			r = newBMOReader(file)
		}
		batch, err := readTransactions(r, rules)
		check.NoError(err, "Cannot parse file %s", fileName)
		transactions = append(transactions, batch...)
	}
	// write transactions
	sort.Stable(transactions)

	if !*keepDupes {
		transactions = dedupTransactions(coin.Transactions, transactions, os.Stderr)
	}

	for _, t := range transactions {
		check.NoError(t.Write(os.Stdout, false, false), "writing transaction")
		fmt.Fprintln(os.Stdout)
	}
}

func writeOFXIDs(w io.Writer) {
	coin.AccountsDo(func(a *coin.Account) {
		if a.OFXAcctId != "" {
			if a.OFXBankId != "" {
				fmt.Fprintf(w, "%s/%s %s\n", a.OFXBankId, a.OFXAcctId, a.FullName)
			} else {
				fmt.Fprintf(w, "%s %s\n", a.OFXAcctId, a.FullName)
			}
		}
	})
}

func dedupTransactions(existing, imported coin.TransactionsByTime, log io.Writer) coin.TransactionsByTime {
	var filtered, day, oldDay coin.TransactionsByTime
	var prevDay time.Time
	for _, t := range imported {
		if !t.Posted.Equal(prevDay) {
			oldDay = existing.Day(t.Posted)
			filtered = append(filtered, day...)
			day = nil
			prevDay = t.Posted
		}
		if t2 := oldDay.FindEqual(t); t2 != nil {
			// cannot merge into the old transaction
			// may lose additional info from the import (e.g. balance :/)
			fmt.Fprintf(log,
				"DROPPING DUPLICATE TRANSACTION:\n%s\n%s\n",
				t2.Location(),
				t)
			continue
		}
		if t2 := day.FindEqual(t); t2 != nil {
			t2.MergeDuplicate(t)
			fmt.Fprintf(log,
				"DROPPING DUPLICATE TRANSACTION:\n%s\n",
				t)
			continue
		}
		day = append(day, t)
	}
	return append(filtered, day...)
}

func readTransactions(r io.Reader, rules *coin.RuleIndex) (transactions []*coin.Transaction, err error) {
	responses, err := ofxgo.ParseResponse(r)
	if err != nil {
		return nil, err
	}

	// read bank transactions
	for _, resp := range responses.Bank {
		resp := resp.(*ofxgo.StatementResponse)
		rules := rules.AccountRulesFor(resp.BankAcctFrom.AcctID.String())
		last := len(resp.BankTranList.Transactions) - 1
		for i, t := range resp.BankTranList.Transactions {
			var balance *big.Rat
			if i == last {
				balance = &(resp.BalAmt.Rat)
			}
			if nt := newTransaction(rules,
				t.DtPosted.Time,
				trim(t.Name.String()+t.Memo.String()),
				t.TrnAmt.Rat,
				balance,
			); nt != nil {
				transactions = append(transactions, nt)
			}
		}
	}
	// read credit card transactions
	for _, resp := range responses.CreditCard {
		resp := resp.(*ofxgo.CCStatementResponse)
		rules := rules.AccountRulesFor(resp.CCAcctFrom.AcctID.String())
		for _, t := range resp.BankTranList.Transactions {
			if nt := newTransaction(rules,
				t.DtPosted.Time,
				t.Name.String(),
				t.TrnAmt.Rat,
				nil,
			); nt != nil {
				transactions = append(transactions, nt)
			}
		}
	}

	return transactions, nil
}

func newTransaction(ars *coin.AccountRules, date time.Time, payee string, amount big.Rat, balance *big.Rat) *coin.Transaction {
	from := ars.Account
	to := coin.Unbalanced
	var notes []string
	rule := ars.RuleFor(payee)
	if rule != nil {
		if rule.Account == nil {
			// drop the transaction
			return nil
		}
		to = rule.Account
		notes = rule.Notes
	}
	amt := coin.NewAmountFrac(amount.Num(), amount.Denom(), ars.Account.Commodity)
	var bal *coin.Amount
	if balance != nil {
		bal = coin.NewAmountFrac(balance.Num(), balance.Denom(), ars.Account.Commodity)
	}
	t := &coin.Transaction{
		Posted:      date,
		Description: payee,
		Notes:       notes,
	}
	t.Post(from, to, amt, bal)
	return t
}
