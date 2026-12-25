globalThis.loadCompiler = async (bytes) => {
  const go = new globalThis.Go();
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
  void go.run(instance);
  return globalThis.compileScreen;
};
