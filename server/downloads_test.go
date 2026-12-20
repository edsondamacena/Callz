package main

import "testing"

func TestDownloadable(t *testing.T) {
	ok := []string{"OpenCall-Setup.exe", "OpenCall.AppImage", "latest.yml", "PCControl-Setup.exe", "PCControl-Linux.tar.gz"}
	no := []string{"", ".env", "x.gz", "../a.exe", "a/b.exe", "notes.yml", "db.sqlite"}
	for _, n := range ok {
		if !downloadable(n) {
			t.Errorf("%q deveria poder ser baixado", n)
		}
	}
	for _, n := range no {
		if downloadable(n) {
			t.Errorf("%q não deveria poder ser baixado", n)
		}
	}
}
