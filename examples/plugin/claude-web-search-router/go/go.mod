module github.com/265866/taproot/examples/plugin/claude-web-search-router/go

go 1.26.10

require (
	github.com/MoeForge/moego v0.1.0-alpha.5
	github.com/265866/taproot v0.0.0
	gopkg.in/yaml.v3 v3.0.1
)

require (
	github.com/sirupsen/logrus v1.9.3 // indirect
	golang.org/x/net v0.62.0 // indirect
	golang.org/x/sys v0.49.0 // indirect
)

replace github.com/265866/taproot => ../../../..

replace github.com/MoeForge/moego => github.com/router-for-me/moego v0.1.3
