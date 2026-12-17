package check

import (
	"bytes"
	"errors"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

func captureFailure(t *testing.T, fn func()) (exited bool, code int, out string) {
	t.Helper()
	var buf bytes.Buffer
	origOut := Output
	origExit := Exit
	Output = &buf
	Exit = func(c int) {
		exited = true
		code = c
		panic("check.Exit")
	}
	defer func() {
		Output = origOut
		Exit = origExit
		out = buf.String()
		if r := recover(); r != nil && r != "check.Exit" {
			panic(r)
		}
	}()
	fn()
	return exited, code, out
}

func TestIf(t *testing.T) {
	exited, _, out := captureFailure(t, func() {
		If(true, "should not fail: %d", 1)
	})
	assert.False(t, exited)
	assert.Equal(t, out, "")

	exited, code, out := captureFailure(t, func() {
		If(false, "failed with %s", "boom")
	})
	assert.True(t, exited)
	assert.Equal(t, code, 1)
	assert.Equal(t, out, "failed with boom\n")
}

func TestNoError(t *testing.T) {
	exited, _, _ := captureFailure(t, func() {
		NoError(nil, "ok")
	})
	assert.False(t, exited)

	exited, code, out := captureFailure(t, func() {
		NoError(errors.New("disk full"), "writing %s", "journal.coin")
	})
	assert.True(t, exited)
	assert.Equal(t, code, 1)
	assert.Equal(t, out, "Error: disk full\nwriting journal.coin\n")
}

func TestEqual(t *testing.T) {
	exited, _, _ := captureFailure(t, func() {
		Equal(42, 42, "same")
	})
	assert.False(t, exited)

	exited, code, out := captureFailure(t, func() {
		Equal(1, 2, "mismatch %s", "count")
	})
	assert.True(t, exited)
	assert.Equal(t, code, 1)
	assert.Equal(t, out, "Not equal\n1\n2\nmismatch count\n")
}

func TestIncludes(t *testing.T) {
	list := []string{"date", "amount", "account"}
	exited, _, _ := captureFailure(t, func() {
		Includes(list, "amount", "invalid field")
	})
	assert.False(t, exited)

	exited, code, out := captureFailure(t, func() {
		Includes(list, "bogus", "field %d invalid", 3)
	})
	assert.True(t, exited)
	assert.Equal(t, code, 1)
	assert.Equal(t, out, "Bad value bogus\nfield 3 invalid\n")
}
