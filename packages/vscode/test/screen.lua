-- From the repository root after pnpm build:vscode
local function smoke()
  local root = vim.fn.getcwd()
  vim.cmd("file " .. vim.fn.fnameescape(vim.fn.tempname() .. ".screen"))
  vim.api.nvim_buf_set_lines(0, 0, -1, false, {
    'screen Shop "店" {',
    '  state { initial ready, done }',
    '  button next "🛒購入" -> checout',
    '  action checkout: ready -> done require canBuy',
    '  draft { agreed bool = false }',
    '  rules { canBuy = agreed }',
    '}',
  })
  local id = assert(vim.lsp.start({
    name = "screen_spec",
    cmd = { "node", root .. "/packages/vscode/dist/screen-spec-lsp.cjs", "--stdio" },
    root_dir = root,
  }))
  local client = assert(vim.lsp.get_client_by_id(id))
  local function wait(predicate, label)
    assert(vim.wait(5000, predicate), label)
  end
  wait(function()
    local d = vim.diagnostic.get(0)[1]
    return d and d.code == "action" and d.lnum == 2 and d.col == #'  button next "🛒購入" -> '
  end, "UTF-16 diagnostic")
  vim.fn.search("checout", "w")
  local function request(method)
    local pos = vim.lsp.util.make_position_params(0, client.offset_encoding)
    return assert(client:request_sync("textDocument/" .. method, pos, 3000, 0)).result
  end
  assert(request("completion")[1].label == "checkout")
  vim.cmd("s/checout/checkout/")
  wait(function() return #vim.diagnostic.get(0) == 0 end, "clear")
  vim.fn.search("checkout", "wc")
  local loc = request("definition")
  assert(loc.uri == vim.uri_from_bufnr(0) and loc.range.start.line == 3 and loc.range.start.character == 9)
  for _, ref in ipairs({{"done", 1}, {"canBuy", 5}, {"agreed", 4}}) do
    vim.fn.cursor(4, 1)
    assert(vim.fn.search(ref[1] == "agreed" and [[= \zsagreed]] or ref[1], "W") > 0)
    assert(vim.tbl_contains(vim.tbl_map(function(item) return item.label end, request("completion")), ref[1]))
    assert(request("definition").range.start.line == ref[2], ref[1])
  end
  client:stop()
  print("Screen Spec DSL OK")
end
local ok, err = pcall(smoke)
if not ok then print(err) vim.cmd("cquit") end
vim.cmd("qa!")
