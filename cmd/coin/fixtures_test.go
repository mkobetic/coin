package main

import (
	"bytes"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/check"
	"github.com/mkobetic/coin/internal/coin"
)

func TestFixtures(t *testing.T) {
	t.Chdir("../..")
	origCwd := cwd
	cwd, _ = os.Getwd()
	t.Cleanup(func() {
		cwd = origCwd
		coin.Reset()
	})
	t.Setenv("COIN_TESTS", "./tests")

	var files []string
	err := filepath.WalkDir("tests", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() && strings.HasSuffix(path, ".test") {
			files = append(files, path)
		}
		return nil
	})
	assert.NoError(t, err)
	assert.True(t, len(files) > 0, "expected at least one fixture file")

	for _, fn := range files {
		fn := fn
		t.Run(fn, func(t *testing.T) {
			coin.Reset()
			cmd := (&cmdTest{}).newCommand("test").(*cmdTest)
			assert.NoError(t, cmd.Parse([]string{fn}))
			cmd.init()
			assert.True(t, len(coin.Tests) > 0, "expected test blocks in %s", fn)
			var out bytes.Buffer
			if !cmd.run(&out) {
				t.Fatalf("fixture failed:\n%s", out.String())
			}
		})
	}
}

func TestCmdTestExitsOnFailure(t *testing.T) {
	t.Cleanup(coin.Reset)
	coin.Reset()
	coin.Load(strings.NewReader(`
commodity CAD
  format 1.00 CAD
account AAA
account BBB

2020/01/01 test
  AAA 1.00 CAD
  BBB

test bal
WRONG OUTPUT
end test
`), "fail.test")
	coin.ResolveAll()

	var exitCode int
	exited := false
	origExit := check.Exit
	check.Exit = func(code int) {
		exited = true
		exitCode = code
	}
	t.Cleanup(func() { check.Exit = origExit })

	cmd := (&cmdTest{}).newCommand("test").(*cmdTest)
	assert.NoError(t, cmd.Parse(nil))
	var out bytes.Buffer
	cmd.execute(&out)

	assert.True(t, exited, "expected cmdTest.execute to exit on failure")
	assert.Equal(t, exitCode, 1)
	assert.True(t, strings.Contains(out.String(), "FAIL"), "expected FAIL in output, got: %s", out.String())
}

func TestCmdModifyTTagReportsModified(t *testing.T) {
	t.Cleanup(coin.Reset)
	coin.Reset()
	coin.Load(strings.NewReader(`
commodity CAD
  format 1.00 CAD
account AAA
account BBB

2020/01/01 test payee
  AAA 1.00 CAD
  BBB
`), "mod.coin")
	coin.ResolveAll()

	cmd := (&cmdModify{}).newCommand("mod").(*cmdModify)
	cmd.setTTag = "#checked"
	assert.True(t, cmd.modify(coin.Transactions[0]), "expected modify to return true when adding -tt: tag")
	assert.EqualStrings(t, coin.Transactions[0].Notes, "#checked")
}

func withTempDB(t *testing.T) string {
	t.Helper()
	coin.Reset()
	dir := t.TempDir()
	origDB := coin.DB
	origAcc := coin.AccountsFile
	origCom := coin.CommoditiesFile
	origPrices := coin.PricesFile
	origTx := coin.TransactionsFile
	coin.DB = dir
	coin.AccountsFile = filepath.Join(dir, coin.AccountsFilename)
	coin.CommoditiesFile = filepath.Join(dir, coin.CommoditiesFilename)
	coin.PricesFile = filepath.Join(dir, coin.PricesFilename)
	coin.TransactionsFile = filepath.Join(dir, coin.TransactionsFilename)
	t.Cleanup(func() {
		coin.Reset()
		coin.DB = origDB
		coin.AccountsFile = origAcc
		coin.CommoditiesFile = origCom
		coin.PricesFile = origPrices
		coin.TransactionsFile = origTx
	})
	return dir
}

func writeJournalFile(t *testing.T, dir, name, content string) string {
	t.Helper()
	fn := filepath.Join(dir, name)
	assert.NoError(t, os.WriteFile(fn, []byte(content), 0o600))
	return fn
}
