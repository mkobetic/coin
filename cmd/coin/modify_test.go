package main

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

func setupModifyJournal(t *testing.T) (dir, txFile string) {
	t.Helper()
	dir = withTempDB(t)
	writeJournalFile(t, dir, coin.CommoditiesFilename, "commodity CAD\n  format 1.00 CAD\n  default\n")
	writeJournalFile(t, dir, coin.AccountsFilename, `
account Assets:Bank
account Expenses:Food
account Expenses:Dining
`)
	txFile = writeJournalFile(t, dir, "2020.coin", `
2020/01/10 Coffee Shop ; #cat:drink
  Expenses:Food  1250.00 CAD ; #split:a
  Assets:Bank   -1250.00 CAD

2020/01/12 Grocery Store
  Expenses:Food  50.00 CAD
  Assets:Bank   -50.00 CAD
`)
	return dir, txFile
}

func TestCmdModifyInPlaceFileRewrite(t *testing.T) {
	_, txFile := setupModifyJournal(t)

	// Move Expenses:Food -> Expenses:Dining and tag transaction & posting for Coffee Shop
	cmd := (&cmdModify{}).newCommand("mod").(*cmdModify)
	assert.NoError(t, cmd.Parse([]string{
		"-p", "coffee",
		"-tt", "cat:drink",
		"-pt", "split:a",
		"-a", "Expenses:Food",
		"-a:", "Expenses:Dining",
		"-tt:", "#reviewed",
		"-pt:", "#ok",
		"-ts",
		txFile,
	}))
	cmd.init()

	var out bytes.Buffer
	cmd.execute(&out)
	assert.Equal(t, len(coin.Transactions), 0)

	data, err := os.ReadFile(txFile)
	assert.NoError(t, err)
	content := string(data)
	assert.True(t, strings.Contains(content, "Coffee Shop ; #cat:drink #reviewed"), "got:\n%s", content)
	assert.True(t, strings.Contains(content, "Expenses:Dining   1,250.00 CAD ; #split:a #ok"), "got:\n%s", content)
	// Unmatched transaction should keep Expenses:Food
	assert.True(t, strings.Contains(content, "Expenses:Food   50.00 CAD"), "got:\n%s", content)
}

func TestAddTagLineWrap(t *testing.T) {
	longNote := strings.Repeat("a", coin.TRANSACTION_LINE_MAX-2)
	notes := addTagLine([]string{longNote}, "#overflow")
	assert.Equal(t, len(notes), 2)
	assert.Equal(t, notes[0], longNote)
	assert.Equal(t, notes[1], "#overflow")
}
