package main

import (
	"bytes"
	"os"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
	"github.com/mkobetic/coin/internal/coin"
)

func TestCmdTestUpdateAndMultiFileRun(t *testing.T) {
	dir := withTempDB(t)

	// Included file with an empty test block to populate
	incFile := writeJournalFile(t, dir, "part1.test", `commodity CAD
  format 1.00 CAD
account AAA
account BBB

2020/01/01 opening
  AAA 10.00 CAD
  BBB

test bal
end test
`)

	// Main file including part1.test and adding two more empty test blocks
	mainFile := writeJournalFile(t, dir, "main.test", `include part1.test

test stats
end test

test acc
end test
`)

	// First run populates empty test blocks in both part1.test and main.test
	cmd := (&cmdTest{}).newCommand("test").(*cmdTest)
	assert.NoError(t, cmd.Parse([]string{mainFile}))
	cmd.init()
	var out bytes.Buffer
	assert.True(t, cmd.run(&out))

	incData, err := os.ReadFile(incFile)
	assert.NoError(t, err)
	assert.True(t, strings.Contains(string(incData), "10.00 CAD | AAA"), "expected populated part1.test:\n%s", string(incData))

	mainData, err := os.ReadFile(mainFile)
	assert.NoError(t, err)
	assert.True(t, strings.Contains(string(mainData), "Transactions: 1"), "expected populated main.test:\n%s", string(mainData))
	assert.True(t, strings.Contains(string(mainData), "AAA"), "expected populated acc output:\n%s", string(mainData))

	// Second run (non-verbose) verifies multi-file OK reporting
	coin.Reset()
	cmd2 := (&cmdTest{}).newCommand("test").(*cmdTest)
	assert.NoError(t, cmd2.Parse([]string{mainFile}))
	cmd2.init()
	out.Reset()
	assert.True(t, cmd2.run(&out))
	assert.True(t, strings.Contains(out.String(), "OK "+incFile))
	assert.True(t, strings.Contains(out.String(), "OK "+mainFile))

	// Third run with -v prints per-test OK lines
	coin.Reset()
	cmd3 := (&cmdTest{}).newCommand("test").(*cmdTest)
	assert.NoError(t, cmd3.Parse([]string{"-v", mainFile}))
	cmd3.init()
	out.Reset()
	assert.True(t, cmd3.run(&out))
	assert.True(t, strings.Contains(out.String(), "OK "+incFile))
	assert.True(t, strings.Contains(out.String(), "test stats") || strings.Contains(out.String(), "stats"))
}

func TestCmdTestEdgeCases(t *testing.T) {
	t.Cleanup(coin.Reset)

	// No tests loaded -> no-op success
	coin.Reset()
	cmd := (&cmdTest{}).newCommand("test").(*cmdTest)
	var out bytes.Buffer
	assert.True(t, cmd.run(&out))
	assert.Equal(t, out.String(), "")

	// Empty command inside test item returns false
	coin.Tests = []*coin.Test{{Cmd: "   "}}
	assert.False(t, cmd.run(&out))

	// Unknown command returns false
	coin.Tests = []*coin.Test{{Cmd: "nosuchcmd"}}
	assert.False(t, cmd.run(&out))
}
