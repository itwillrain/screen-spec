globalThis.loadCompiler = async (bytes) => {
  const { instance } = await WebAssembly.instantiate(bytes);
  const { memory, reserve, run, size } = instance.exports;
  const encoder = new TextEncoder(),
    decoder = new TextDecoder();
  return (source) => {
    const input = encoder.encode(source);
    const start = reserve(input.length);
    new Uint8Array(memory.buffer, start, input.length).set(input);
    const result = run();
    return decoder.decode(new Uint8Array(memory.buffer, result, size()));
  };
};
