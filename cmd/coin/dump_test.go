package main

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

func setupDumpFixture(t *testing.T) (dir, file string) {
	t.Helper()
	dir = withTempDB(t)
	writeJournalFile(t, dir, coin.CommoditiesFilename, `
commodity CAD
  note Canadian Dollar
  format 1,000.00 CAD
  default

commodity USD
  note US Dollar
  format 1,000.00 USD
  symbol USD.TO
  nomarket
`)
	writeJournalFile(t, dir, coin.PricesFilename, "P 2020/01/05 USD 1.30 CAD\n")
	writeJournalFile(t, dir, coin.AccountsFilename, `
account Assets:Bank
  note Checking
  commodity CAD

account Expenses:Food
  commodity CAD
`)
	writeJournalFile(t, dir, coin.TransactionsFilename, `
2020/01/10 Coffee & Tea ; #cat:drink
  Expenses:Food 12.50 CAD
  Assets:Bank
`)
	file = writeJournalFile(t, dir, "standalone.coin", `
commodity CAD
  format 1.00 CAD
  default

account Assets:Cash
account Expenses:Misc

2020/02/01 Snack
  Expenses:Misc 3.00 CAD
  Assets:Cash
`)
	return dir, file
}

func TestCmdDumpFromCOINDBAndSections(t *testing.T) {
	setupDumpFixture(t)

	// Default (no section flags) loads $COINDB and emits full Journal
	cmd := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmd.Parse(nil))
	cmd.init()

	var out bytes.Buffer
	cmd.execute(&out)
	raw := out.String()
	// HTML characters like '&' should not be escaped
	assert.True(t, strings.Contains(raw, `"Coffee & Tea"`), "got:\n%s", raw)

	var full map[string]any
	assert.NoError(t, json.Unmarshal(out.Bytes(), &full))
	assert.Equal(t, len(full), 4)
	assert.NotNil(t, full["commodities"])
	assert.NotNil(t, full["prices"])
	assert.NotNil(t, full["accounts"])
	assert.NotNil(t, full["transactions"])

	// Single section: -c
	out.Reset()
	cmdC := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmdC.Parse([]string{"-c"}))
	cmdC.execute(&out)
	var coms map[string]map[string]any
	assert.NoError(t, json.Unmarshal(out.Bytes(), &coms))
	assert.Equal(t, len(coms), 2)
	assert.Equal(t, coms["USD"]["symbol"], "USD.TO")
	assert.Equal(t, coms["USD"]["nomarket"], true)

	// Single section: -p
	out.Reset()
	cmdP := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmdP.Parse([]string{"-p"}))
	cmdP.execute(&out)
	var prices []map[string]any
	assert.NoError(t, json.Unmarshal(out.Bytes(), &prices))
	assert.Equal(t, len(prices), 1)
	assert.Equal(t, prices[0]["value"], "1.30 CAD")

	// Single section: -a
	out.Reset()
	cmdA := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmdA.Parse([]string{"-a"}))
	cmdA.execute(&out)
	var accts map[string]map[string]any
	assert.NoError(t, json.Unmarshal(out.Bytes(), &accts))
	assert.Equal(t, accts["Assets:Bank"]["description"], "Checking")
	_, hasOFX := accts["Assets:Bank"]["ofx_acctid"]
	assert.False(t, hasOFX)

	// Single section: -t
	out.Reset()
	cmdT := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmdT.Parse([]string{"-t"}))
	cmdT.execute(&out)
	var txs []map[string]any
	assert.NoError(t, json.Unmarshal(out.Bytes(), &txs))
	assert.Equal(t, len(txs), 1)
	assert.Equal(t, txs[0]["description"], "Coffee & Tea")

	// Multiple sections: -c -p
	out.Reset()
	cmdCP := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmdCP.Parse([]string{"-c", "-p"}))
	cmdCP.execute(&out)
	var partial map[string]any
	assert.NoError(t, json.Unmarshal(out.Bytes(), &partial))
	assert.Equal(t, len(partial), 2)
	assert.NotNil(t, partial["commodities"])
	assert.NotNil(t, partial["prices"])

	// Multiple sections: -a -t
	out.Reset()
	cmdAT := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmdAT.Parse([]string{"-a", "-t"}))
	cmdAT.execute(&out)
	partial = nil
	assert.NoError(t, json.Unmarshal(out.Bytes(), &partial))
	assert.Equal(t, len(partial), 2)
	assert.NotNil(t, partial["accounts"])
	assert.NotNil(t, partial["transactions"])
}

func TestCmdDumpStandaloneFileAndEmptySlices(t *testing.T) {
	_, file := setupDumpFixture(t)

	// Positional file argument loads standalone file + resolves it; empty prices must emit []
	cmd := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmd.Parse([]string{file}))
	cmd.init()

	var out bytes.Buffer
	cmd.execute(&out)
	assert.True(t, strings.Contains(out.String(), "\"prices\": []"), "expected empty array for prices, got:\n%s", out.String())

	var full map[string]any
	assert.NoError(t, json.Unmarshal(out.Bytes(), &full))
	txs := full["transactions"].([]any)
	assert.Equal(t, len(txs), 1)

	// Empty journal normalizes all sections to {} / []
	coin.Reset()
	out.Reset()
	cmdEmpty := (&cmdDump{}).newCommand("dump").(*cmdDump)
	assert.NoError(t, cmdEmpty.Parse(nil))
	cmdEmpty.execute(&out)
	assert.True(t, strings.Contains(out.String(), "\"commodities\": {}"))
	assert.True(t, strings.Contains(out.String(), "\"prices\": []"))
	assert.True(t, strings.Contains(out.String(), "\"accounts\": {}"))
	assert.True(t, strings.Contains(out.String(), "\"transactions\": []"))
}
