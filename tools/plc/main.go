// plc compiles Panorama sources (.xml/.js) into the resources the game loads
// (.vxml_c/.vjs_c) using the modlock library. No Valve tools needed.
//
//	plc -addon counterlens -src mod/panorama-src -out build/vpkroot panorama/layout/x.xml panorama/scripts/y.js
package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"github.com/paralin/modlock/source2/panorama"
)

func main() {
	addon := flag.String("addon", "counterlens", "addon name recorded in the edit info")
	src := flag.String("src", ".", "source root (paths are relative to it)")
	out := flag.String("out", "build", "output root")
	flag.Parse()
	if flag.NArg() == 0 {
		fmt.Fprintln(os.Stderr, "usage: plc [-addon a] [-src dir] [-out dir] panorama/... ")
		os.Exit(2)
	}
	for _, rel := range flag.Args() {
		rel = filepath.ToSlash(rel)
		target, ok := panorama.Compiled(rel)
		if !ok {
			fail("%s: not a .xml or .js file", rel)
		}
		source, err := os.ReadFile(filepath.Join(*src, rel))
		if err != nil {
			fail("%v", err)
		}
		data, err := panorama.Compile(*addon, rel, source)
		if err != nil {
			fail("%s: %v", rel, err)
		}
		dst := filepath.Join(*out, filepath.FromSlash(target))
		if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
			fail("%v", err)
		}
		if err := os.WriteFile(dst, data, 0o644); err != nil {
			fail("%v", err)
		}
		fmt.Printf("%s -> %s (%d bytes)\n", rel, target, len(data))
	}
}

func fail(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "plc: "+format+"\n", args...)
	os.Exit(1)
}
