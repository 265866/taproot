package main

import "C"
import (
	"github.com/265866/taproot/examples/plugin/internal/bridge"
	"github.com/265866/taproot/sdk/pluginabi/v2/native"
	"unsafe"
)

//export cliproxy_plugin_init_v2
func cliproxy_plugin_init_v2(host, plugin unsafe.Pointer) C.int {
	return C.int(native.Init(host, plugin, bridge.Binary(dispatch), nil))
}
