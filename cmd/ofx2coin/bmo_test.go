package main

import (
	"io"
	"strings"
	"testing"

	"github.com/mkobetic/coin/internal/assert"
)

func Test_BMOReader(t *testing.T) {
	in := `


OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE
<OFX>
hello
<BANKMSGSET><BANKMSGSETV1>
world


and
<BANKMSGSET>
again
<BANKMSGSET><BANKMSGSETV1>
and
done
<BANKMSGSET><BANKMSGSETV1>
`
	out := `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:USASCII
CHARSET:1252
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX>
hello
world


and
<BANKMSGSET>
again
and
done
`
	r := newBMOReader(strings.NewReader(in))
	got, err := io.ReadAll(r)
	assert.NoError(t, err)
	assert.Equal(t, string(got), out)
}
