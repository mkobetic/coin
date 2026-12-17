package main

import (
	"bytes"
	"flag"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

func TestCmdVersionAndUsage(t *testing.T) {
	origBuilt, origBranch, origCommit, origGo := coin.Built, coin.Branch, coin.Commit, coin.GoVersion
	t.Cleanup(func() {
		coin.Built, coin.Branch, coin.Commit, coin.GoVersion = origBuilt, origBranch, origCommit, origGo
	})
	coin.Built = "2026-01-01 00:00:00"
	coin.Branch = "main"
	coin.Commit = "abc1234"
	coin.GoVersion = "go1.24"

	cmd := (&cmdVersion{}).newCommand("version").(*cmdVersion)
	cmd.init()
	var out bytes.Buffer
	cmd.execute(&out)
	assert.Equal(t, out.String(), "built on 2026-01-01 00:00:00\nbuilt from main@abc1234\nbuilt with go1.24\n")

	// Usage prints command usage via flag.CommandLine.Output()
	var usageBuf bytes.Buffer
	origFlagOut := flag.CommandLine.Output()
	flag.CommandLine.SetOutput(&usageBuf)
	t.Cleanup(func() { flag.CommandLine.SetOutput(origFlagOut) })
	cmd.Usage()
	assert.True(t, strings.Contains(usageBuf.String(), "Print version information"))
}

func TestSubcommandInitAndTrimLocation(t *testing.T) {
	dir := withTempDB(t)
	writeJournalFile(t, dir, coin.CommoditiesFilename, "commodity CAD\n  format 1.00 CAD\n  default\n")
	writeJournalFile(t, dir, coin.PricesFilename, "")
	writeJournalFile(t, dir, coin.AccountsFilename, "account Assets:Bank\naccount Expenses:Food\n")
	writeJournalFile(t, dir, coin.TransactionsFilename, "2020/01/01 Lunch ; #tag1\n  Expenses:Food 10.00 CAD\n  Assets:Bank\n")

	for _, tc := range []struct {
		name string
		args []string
		ctor func() command
	}{
		{"accounts", nil, func() command { return (&cmdAccounts{}).newCommand("acc") }},
		{"balance", nil, func() command { return (&cmdBalance{}).newCommand("bal") }},
		{"register", []string{"Expenses:Food"}, func() command { return (&cmdRegister{}).newCommand("reg") }},
		{"stats", nil, func() command { return (&cmdStats{}).newCommand("stats") }},
		{"tags", nil, func() command { return (&cmdTags{}).newCommand("tags") }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			coin.Reset()
			c := tc.ctor()
			assert.NoError(t, c.Parse(tc.args))
			c.init()
			assert.True(t, len(coin.AccountsByName) >= 2)
		})
	}

	// trimLocation strips cached cwd prefix
	locWithCwd := filepath.Join(cwd, "sub", "file.coin:10")
	assert.Equal(t, trimLocation(locWithCwd), "."+string(filepath.Separator)+"sub"+string(filepath.Separator)+"file.coin:10")
	assert.Equal(t, trimLocation("relative.coin:5"), "relative.coin:5")
}
