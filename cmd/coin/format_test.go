package main

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

func setupFormatJournal(t *testing.T) (dir, txFile string) {
	t.Helper()
	dir = withTempDB(t)
	writeJournalFile(t, dir, coin.CommoditiesFilename, `
commodity CAD
  format 1.00 CAD
  default

commodity NBC814
  format 1.0000 NBC814
`)
	writeJournalFile(t, dir, coin.AccountsFilename, `
account Assets:Bank
  commodity CAD

account Assets:Fund
  commodity NBC814

account Expenses:Food
  commodity CAD
`)
	txFile = writeJournalFile(t, dir, "2020.coin", `
2020/02/01   Second   Store   ;   extra   spaces  
  Expenses:Food 1500.00 CAD
  Assets:Bank

2020/01/15 Buy Fund
  Assets:Fund 10.0000 NBC814
  Assets:Bank -200.00 CAD
`)
	return dir, txFile
}

func TestCmdFormatStdoutWithFlags(t *testing.T) {
	_, txFile := setupFormatJournal(t)

	cmd := (&cmdFormat{}).newCommand("fmt").(*cmdFormat)
	assert.NoError(t, cmd.Parse([]string{"-t", "-ledger", "-ts", txFile}))
	cmd.init()

	var out bytes.Buffer
	cmd.execute(&out)
	got := out.String()

	// Transactions sorted chronologically, whitespace trimmed, ledger-quoted, thousand separators applied
	idxJan := strings.Index(got, "2020/01/15 Buy Fund")
	idxFeb := strings.Index(got, "2020/02/01 Second Store ; extra spaces")
	assert.True(t, idxJan >= 0 && idxFeb > idxJan, "expected sorted & trimmed output, got:\n%s", got)
	assert.True(t, strings.Contains(got, `"NBC814"`), "expected ledger-quoted commodity, got:\n%s", got)
	assert.True(t, strings.Contains(got, "1,500.00 CAD"), "expected thousand separator, got:\n%s", got)
	assert.Equal(t, len(coin.Transactions), 0)
}

func TestCmdFormatInPlace(t *testing.T) {
	_, txFile := setupFormatJournal(t)

	cmd := (&cmdFormat{}).newCommand("fmt").(*cmdFormat)
	assert.NoError(t, cmd.Parse([]string{"-i", "-t", txFile}))
	cmd.init()

	var out bytes.Buffer
	cmd.execute(&out)
	assert.Equal(t, out.String(), "")

	data, err := os.ReadFile(txFile)
	assert.NoError(t, err)
	content := string(data)
	assert.True(t, strings.Contains(content, "2020/01/15 Buy Fund"))
	assert.True(t, strings.Contains(content, "2020/02/01 Second Store ; extra spaces"))
	assert.Equal(t, len(coin.Transactions), 0)
}

func TestCmdFormatCommoditiesAccountsPricesInit(t *testing.T) {
	dir, _ := setupFormatJournal(t)
	writeJournalFile(t, dir, coin.PricesFilename, "P 2020/01/05 NBC814 20.00 CAD\n")

	for _, tc := range []struct {
		flag string
		want string
	}{
		{"-c", "commodity NBC814"},
		{"-a", "account Assets:Fund"},
		{"-p", "P 2020/01/05 NBC814 20.00 CAD"},
	} {
		t.Run(tc.flag, func(t *testing.T) {
			coin.Reset()
			cmd := (&cmdFormat{}).newCommand("fmt").(*cmdFormat)
			assert.NoError(t, cmd.Parse([]string{tc.flag}))
			cmd.init()
			var out bytes.Buffer
			cmd.execute(&out)
			assert.True(t, strings.Contains(out.String(), tc.want), "got:\n%s", out.String())
		})
	}
}
