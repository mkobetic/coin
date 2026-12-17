package check

import (
	"fmt"
	"io"
	"os"
)

var (
	Output io.Writer = os.Stderr
	Exit             = os.Exit
)

func If(holds bool, format string, args ...interface{}) {
	if holds {
		return
	}
	fmt.Fprintf(Output, format+"\n", args...)
	Exit(1)
}

var OK = If

func NoError(err error, format string, args ...interface{}) {
	If(err == nil, "Error: %s\n"+format, append([]interface{}{err}, args...)...)
}

func Equal(a, b interface{}, format string, args ...interface{}) {
	If(a == b, "Not equal\n%v\n%v\n"+format, append([]interface{}{a, b}, args...)...)
}

func Includes(list []string, s string, format string, args ...interface{}) {
	for _, each := range list {
		if each == s {
			return
		}
	}
	fmt.Fprintf(Output, "Bad value %s\n"+format+"\n", append([]interface{}{s}, args...)...)
	Exit(1)
}
