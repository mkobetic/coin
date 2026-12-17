package main

import (
	"fmt"
	"io"
	"regexp"

	"github.com/mkobetic/coin/internal/check"
	"github.com/mkobetic/coin/internal/coin"
)

func init() {
	(&cmdBalance{}).newCommand("balance", "bal", "b")
}

type cmdBalance struct {
	flagsWithUsage
	begin, end  coin.Date
	payee       string
	tag         string
	zeroBalance bool
	level       int
	thousandSep bool
}

func (*cmdBalance) newCommand(names ...string) command {
	var cmd cmdBalance
	cmd.FlagSet = newCommand(&cmd, names...)
	setUsage(cmd.FlagSet, `(balance|bal|b) [flags] [account]

Lists balances for account and its subaccounts (default: Root).`)
	cmd.Var(&cmd.begin, "b", "begin balance from this date")
	cmd.Var(&cmd.end, "e", "end balance on this date")
	cmd.StringVar(&cmd.payee, "p", "", "use only postings matching the payee (regex)")
	cmd.StringVar(&cmd.tag, "t", "", "use only postings matching the tag[:value] (regex)")
	cmd.BoolVar(&cmd.zeroBalance, "z", false, "list accounts with zero total balance")
	cmd.IntVar(&cmd.level, "l", 0, "print accounts up to this level, 0 means all")
	cmd.BoolVar(&cmd.thousandSep, "ts", false, "print amounts with thousand separators")
	return &cmd
}

func (cmd *cmdBalance) init() {
	coin.LoadAll()
}

func (cmd *cmdBalance) execute(f io.Writer) {
	account := coin.Root
	if cmd.NArg() > 0 {
		account = coin.MustFindAccount(cmd.Arg(0))
	}
	totals := make(balances)
	cumulative := make(balances)
	account.WithChildrenDo(func(a *coin.Account) {
		total := coin.NewZeroAmount(a.Commodity)
		for _, p := range cmd.trim(a.Postings) {
			err := total.AddIn(p.Quantity)
			check.NoError(err, "adding posting for %s: %s\n", a.FullName, p.Transaction.Location())
		}
		totals[a] = total
		cumulative[a] = total.Copy()
	})
	account.FirstWithChildrenDo(func(a *coin.Account) {
		cump := cumulative[a.Parent]
		if cump == nil {
			return
		}
		cum := cumulative[a]
		err := cump.AddIn(cum)
		check.NoError(err, "cannot add total to parent of %s\n", a.FullName)
	})
	cmd.print(f, account, totals, cumulative)
}

func (cmd *cmdBalance) print(f io.Writer, acc *coin.Account, totals, cumulative balances) {
	width, cumWidth, curWidth := totals.maxWidth(cmd.thousandSep), cumulative.maxWidth(cmd.thousandSep), cumulative.curWidth()
	lineFmt := "%*a | %*a %-*s | %s\n"
	if cmd.thousandSep {
		lineFmt = "%*d | %*d %-*s | %s\n"
	}
	acc.WithChildrenDo(func(a *coin.Account) {
		if cmd.level != 0 && a.Depth() > cmd.level {
			return
		}
		if tot, cum := totals[a], cumulative[a]; cmd.zeroBalance || !cum.IsZero() {
			fmt.Fprintf(f, lineFmt,
				width, tot, cumWidth, cum, curWidth, a.CommodityId, a.FullName)
		}
	})
}

func (cmd *cmdBalance) trim(ps []*coin.Posting) postings {
	ps = trim(ps, cmd.begin, cmd.end)
	if len(cmd.payee) > 0 {
		var pps []*coin.Posting
		r := regexp.MustCompile("(?i)" + cmd.payee)
		for _, p := range ps {
			if r.MatchString(p.Transaction.Description) {
				pps = append(pps, p)
			}
		}
		ps = pps
	}
	if len(cmd.tag) > 0 {
		var pps []*coin.Posting
		r := coin.NewTagMatcher(cmd.tag)
		for _, p := range ps {
			if r.Match(p.Tags) || r.Match(p.Transaction.Tags) {
				pps = append(pps, p)
			}
		}
		ps = pps
	}
	return postings(ps)
}

type balances map[*coin.Account]*coin.Amount

func (bs balances) maxWidth(thousandSep bool) int {
	var max int
	for acc, amt := range bs {
		w := amt.Width(acc.Commodity.Decimals)
		if thousandSep {
			w = amt.WidthWithDelimiters(acc.Commodity.Decimals)
		}
		if w > max {
			max = w
		}
	}
	return max
}

// curWidth returns maximum currency width in the totals
func (bs balances) curWidth() int {
	var max int
	for _, b := range bs {
		if w := len(b.Id); w > max {
			max = w
		}
	}
	return max
}
