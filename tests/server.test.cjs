const test = require('node:test');
const assert = require('node:assert/strict');
const { validAddress, validToken, validAmount, shapePair, shapeGeckoNewPools, constantTimeEqual } = require('../server.cjs');

test('validates EVM addresses without accepting malformed input', () => {
  assert.equal(validAddress('0x' + 'a'.repeat(40)), true);
  assert.equal(validAddress('0x' + 'g'.repeat(40)), false);
  assert.equal(validAddress('0x1234'), false);
  assert.equal(validAddress('0x' + '0'.repeat(40)), false);
  assert.equal(validAddress(null), false);
});

test('market pair shaping exposes warning flags for thin data', () => {
  const shaped = shapePair({ chainId:'bsc', baseToken:{name:'Example',symbol:'EX'}, priceUsd:'0.01', liquidity:{usd:200}, volume:{h24:50}, txns:{h24:{buys:4,sells:0}}, priceChange:{h24:12} });
  assert.equal(shaped.symbol, 'EX');
  assert.equal(shaped.change24h, 12);
  assert.ok(shaped.riskFlags.includes('Low/unknown liquidity'));
  assert.ok(shaped.riskFlags.includes('No reported sells'));
});

test('admin secret comparison handles equal and unequal values', () => {
  assert.equal(constantTimeEqual('secret', 'secret'), true);
  assert.equal(constantTimeEqual('secret', 'wrong'), false);
  assert.equal(constantTimeEqual('secret', 'secret-long'), false);
});


test('validates aggregator token addresses and base-unit amounts', () => {
  assert.equal(validToken('0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'), true);
  assert.equal(validToken('0x' + 'b'.repeat(40)), true);
  assert.equal(validToken('not-a-token'), false);
  assert.equal(validAmount('1000000000000000000'), true);
  assert.equal(validAmount('0'), false);
  assert.equal(validAmount('1e18'), false);
  assert.equal(validAmount('-1'), false);
});


test('JIMI token source declares fixed supply and no mint entry point', () => {
  const fs = require('node:fs');
  const source = fs.readFileSync(require('node:path').join(__dirname, '..', 'contracts', 'JIMI.sol'), 'utf8');
  assert.match(source, /INITIAL_SUPPLY\s*=\s*1_000_000_000\s*\*\s*10\s*\*\*\s*18/);
  assert.doesNotMatch(source, /function\s+mint\s*\(/i);
  assert.match(source, /_mint\(msg\.sender,\s*INITIAL_SUPPLY\)/);
});

test('quote and build endpoints bind a fee-bearing route to the requesting wallet', async () => {
  const http = require('node:http');
  const fs = require('node:fs');
  const path = require('node:path');
  const { handle } = require('../server.cjs');
  const configPath = path.join(__dirname, '..', 'data', 'config.json');
  const oldConfig = fs.readFileSync(configPath, 'utf8');
  const originalFetch = global.fetch;
  const oldSwapFlag = process.env.JIMI_ENABLE_SWAPS;
  const sender = '0x1111111111111111111111111111111111111111';
  const receiver = '0x2222222222222222222222222222222222222222';
  const tokenOut = '0x3333333333333333333333333333333333333333';
  const routeSummary = {
    tokenIn: '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', amountIn: '10000000000000000', amountInUsd: '1',
    tokenOut, amountOut: '990000', amountOutUsd: '0.99', gas: '100000', gasUsd: '0.01',
    extraFee: { feeAmount: '20', chargeFeeBy: 'currency_out', isInBps: true, feeReceiver: receiver },
    route: [], routeID: 'route-test', checksum: 'checksum-test', timestamp: 1
  };
  const observed = { quoteFee: null, quoteReceiver: null, buildBody: null, routeSummary: null };
  const server = http.createServer(handle);
  try {
    fs.writeFileSync(configPath, JSON.stringify({ protocolFeeBps: 20, treasuryAddress: receiver, jimiTokenAddress: '', chainId: 56, updatedAt: null }));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    global.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(base)) return originalFetch(input, init);
      if (url.includes('/routes?')) {
        const parsed = new URL(url);
        observed.quoteFee = parsed.searchParams.get('feeAmount');
        observed.quoteReceiver = parsed.searchParams.get('feeReceiver');
        observed.routeSummary = { ...routeSummary, tokenIn: parsed.searchParams.get('tokenIn'), tokenOut: parsed.searchParams.get('tokenOut'), amountIn: parsed.searchParams.get('amountIn') };
        return new Response(JSON.stringify({ code: '0', message: 'successfully', data: { routeSummary: observed.routeSummary } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.endsWith('/route/build')) {
        observed.buildBody = JSON.parse(init.body);
        return new Response(JSON.stringify({ code: '0', data: { data: '0xabcdef', routerAddress: '0x4444444444444444444444444444444444444444', transactionValue: '0', gas: '100000' } }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error('Unexpected mocked fetch URL: ' + url);
    };
    const quoteResponse = await originalFetch(`${base}/api/quote?tokenIn=0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&tokenOut=${tokenOut}&amountIn=10000000000000000&sender=${sender}&slippageBps=50`);
    assert.equal(quoteResponse.status, 200);
    const quote = await quoteResponse.json();
    assert.equal(quote.feeBps, 20);
    assert.equal(observed.quoteFee, '20');
    assert.equal(observed.quoteReceiver, receiver);

    process.env.JIMI_ENABLE_SWAPS = 'false';
    const disabledBuild = await originalFetch(`${base}/api/build`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteId: quote.quoteId, sender, recipient: sender }) });
    assert.equal(disabledBuild.status, 403);
    process.env.JIMI_ENABLE_SWAPS = 'true';
    const buildResponse = await originalFetch(`${base}/api/build`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteId: quote.quoteId, sender, recipient: sender }) });
    assert.equal(buildResponse.status, 200);
    const built = await buildResponse.json();
    assert.equal(built.to, '0x4444444444444444444444444444444444444444');
    assert.equal(built.feeBps, 20);
    assert.deepEqual(observed.buildBody.routeSummary, observed.routeSummary);
    assert.equal(observed.buildBody.sender, sender);
    assert.ok(built.preparedId);
    const validationResponse = await originalFetch(`${base}/api/validate-prepared`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preparedId: built.preparedId, sender }) });
    assert.equal(validationResponse.status, 200);
    assert.equal((await validationResponse.json()).ok, true);
    const duplicateValidation = await originalFetch(`${base}/api/validate-prepared`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preparedId: built.preparedId, sender }) });
    assert.equal(duplicateValidation.status, 409);
    const reverseSender = '0x6666666666666666666666666666666666666666';
    const reverseResponse = await originalFetch(`${base}/api/quote?tokenIn=${tokenOut}&tokenOut=0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&amountIn=990000&sender=${reverseSender}&slippageBps=50`);
    assert.equal(reverseResponse.status, 200);
    const reverseQuote = await reverseResponse.json();
    assert.equal(reverseQuote.tokenIn.toLowerCase(), tokenOut.toLowerCase());
    assert.equal(reverseQuote.tokenOut.toLowerCase(), '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee');
    assert.equal(reverseQuote.amountIn, '990000');
  } finally {
    global.fetch = originalFetch;
    if (oldSwapFlag === undefined) delete process.env.JIMI_ENABLE_SWAPS; else process.env.JIMI_ENABLE_SWAPS = oldSwapFlag;
    fs.writeFileSync(configPath, oldConfig);
    await new Promise(resolve => server.close(resolve));
  }
});

test('contract-check endpoint performs read-only BSC RPC checks and leaves sellability unknown', async () => {
  const http = require('node:http');
  const { handle } = require('../server.cjs');
  const originalFetch = global.fetch;
  const token = '0x5555555555555555555555555555555555555555';
  const server = http.createServer(handle);
  const abiString = value => {
    const hex = Buffer.from(value, 'utf8').toString('hex');
    const pad = hex.padEnd(Math.ceil(hex.length / 64) * 64, '0');
    return '0x' + (32n).toString(16).padStart(64, '0') + (BigInt(hex.length / 2)).toString(16).padStart(64, '0') + pad;
  };
  const word = value => '0x' + BigInt(value).toString(16).padStart(64, '0');
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    global.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(base)) return originalFetch(input, init);
      if (url === 'https://bsc-dataseed.binance.org/') {
        const body = JSON.parse(init.body);
        let result;
        if (body.method === 'eth_getCode') result = '0x60006000';
        else if (body.method === 'eth_getStorageAt') result = word(0);
        else if (body.method === 'eth_call') {
          const selector = body.params[0].data;
          if (selector === '0x06fdde03') result = abiString('JIMI Test');
          else if (selector === '0x95d89b41') result = abiString('JTEST');
          else if (selector === '0x313ce567') result = word(18);
          else if (selector === '0x18160ddd') result = word(1000000000n * 10n ** 18n);
          else if (selector === '0x8da5cb5b') result = '0x' + '0'.repeat(24) + '1'.repeat(40);
          else if (selector === '0x5c975abb') result = word(0);
          else result = '0x';
        } else throw new Error('Unexpected RPC method: ' + body.method);
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error('Unexpected mocked fetch URL: ' + url);
    };
    const response = await originalFetch(`${base}/api/security?address=${token}`);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.codeExists, true);
    assert.equal(result.codeLengthBytes, 4);
    assert.equal(result.name, 'JIMI Test');
    assert.equal(result.symbol, 'JTEST');
    assert.equal(result.decimals, 18);
    assert.equal(result.isPaused, false);
    assert.equal(result.isProxy, false);
    assert.equal(result.buyTax, null);
    assert.equal(result.sellTax, null);
    assert.equal(result.isHoneypot, null);
    assert.equal(result.sellability, 'Not simulated');
  } finally {
    global.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
  }
});

test('fee-bearing quotes are blocked until a treasury address is configured', async () => {
  const http = require('node:http');
  const fs = require('node:fs');
  const path = require('node:path');
  const { handle } = require('../server.cjs');
  const configPath = path.join(__dirname, '..', 'data', 'config.json');
  const oldConfig = fs.readFileSync(configPath, 'utf8');
  const server = http.createServer(handle);
  try {
    fs.writeFileSync(configPath, JSON.stringify({ protocolFeeBps: 20, treasuryAddress: '', jimiTokenAddress: '', chainId: 56, updatedAt: null }));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const response = await fetch(`${base}/api/quote?tokenIn=0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee&tokenOut=0x3333333333333333333333333333333333333333&amountIn=10000000000000000&sender=0x5555555555555555555555555555555555555555`);
    assert.equal(response.status, 409);
    const body = await response.json();
    assert.match(body.error, /treasury/i);
  } finally {
    fs.writeFileSync(configPath, oldConfig);
    await new Promise(resolve => server.close(resolve));
  }
});


test('new-pool shaping selects the non-quote token when WBNB is the base asset', () => {
  const payload = {
    data: [{
      id: 'bsc_0x9999999999999999999999999999999999999999',
      attributes: {
        address: '0x9999999999999999999999999999999999999999',
        pool_created_at: '2026-12-03T10:00:00Z',
        base_token_price_usd: '600', quote_token_price_usd: '0.0001',
        price_change_percentage: { h24: '10' }, reserve_in_usd: '25000',
        volume_usd: { h24: '12000' }, transactions: { h24: { buys: 20, sells: 8 } }
      },
      relationships: {
        base_token: { data: { id: 'bsc_0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', type: 'token' } },
        quote_token: { data: { id: 'bsc_0x8888888888888888888888888888888888888888', type: 'token' } },
        dex: { data: { id: 'pancakeswap_v2', type: 'dex' } }
      }
    }],
    included: [
      { id: 'bsc_0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', type: 'token', attributes: { address: '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', name: 'Wrapped BNB', symbol: 'WBNB' } },
      { id: 'bsc_0x8888888888888888888888888888888888888888', type: 'token', attributes: { address: '0x8888888888888888888888888888888888888888', name: 'New Coin', symbol: 'NEW', image_url: 'https://example.test/new.png' } }
    ]
  };
  const [token] = shapeGeckoNewPools(payload);
  assert.equal(token.symbol, 'NEW');
  assert.equal(token.address, '0x8888888888888888888888888888888888888888');
  assert.equal(token.priceUsd, 0.0001);
  assert.ok(token.change24h < 0);
  assert.equal(token.liquidityUsd, 25000);
  assert.equal(token.dexId, 'pancakeswap_v2');
});

test('market endpoint combines DexScreener metrics with GeckoTerminal new pools', async () => {
  const http = require('node:http');
  const { handle } = require('../server.cjs');
  const originalFetch = global.fetch;
  const token = '0x7777777777777777777777777777777777777777';
  const pool = '0x9999999999999999999999999999999999999999';
  const server = http.createServer(handle);
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    global.fetch = async (input, init) => {
      const url = String(input);
      if (url.startsWith(base)) return originalFetch(input, init);
      if (url.endsWith('/token-profiles/latest/v1')) return new Response(JSON.stringify([{ chainId: 'bsc', tokenAddress: token, description: 'Profile' }]), { status: 200 });
      if (url.endsWith('/token-boosts/latest/v1')) return new Response('[]', { status: 200 });
      if (url.includes('/networks/bsc/pools?sort=h24_volume_usd_desc')) return new Response(JSON.stringify({
        data: [{ id: `bsc_${pool}`, attributes: { address: pool, pool_created_at: new Date().toISOString(), base_token_price_usd: '0.001', price_change_percentage: { h24: '4' }, reserve_in_usd: '30000', volume_usd: { h24: '9000' }, transactions: { h24: { buys: 12, sells: 7 } } }, relationships: { base_token: { data: { id: `bsc_${token}`, type: 'token' } }, dex: { data: { id: 'pancakeswap_v2', type: 'dex' } } } }],
        included: [{ id: `bsc_${token}`, type: 'token', attributes: { address: token, name: 'New Test', symbol: 'NT', image_url: null } }]
      }), { status: 200 });
      if (url.includes('/networks/bsc/new_pools')) return new Response(JSON.stringify({
        data: [{ id: `bsc_${pool}`, attributes: { address: pool, pool_created_at: new Date().toISOString(), base_token_price_usd: '0.001', price_change_percentage: { h24: '4' }, reserve_in_usd: '30000', volume_usd: { h24: '9000' }, transactions: { h24: { buys: 12, sells: 7 } } }, relationships: { base_token: { data: { id: `bsc_${token}`, type: 'token' } }, dex: { data: { id: 'pancakeswap_v2', type: 'dex' } } } }],
        included: [{ id: `bsc_${token}`, type: 'token', attributes: { address: token, name: 'New Test', symbol: 'NT', image_url: null } }]
      }), { status: 200 });
      if (url.includes('/tokens/v1/bsc/')) return new Response(JSON.stringify([{ chainId: 'bsc', dexId: 'pancakeswap', pairAddress: pool, baseToken: { address: token, name: 'New Test', symbol: 'NT' }, priceUsd: '0.001', liquidity: { usd: 30000 }, volume: { h24: 9000 }, txns: { h24: { buys: 12, sells: 7 } }, priceChange: { h24: 4 } }]), { status: 200 });
      throw new Error('Unexpected mocked fetch URL: ' + url);
    };
    const response = await originalFetch(`${base}/api/market`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.newTokenSource, 'GeckoTerminal new pools');
    assert.equal(data.newTokens[0].symbol, 'NT');
    assert.equal(data.tokens[0].symbol, 'NT');
    assert.equal(data.totalTokens, 1);
  } finally {
    global.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
  }
});

test('JIMI campaign blocks repeated task submissions and duplicate content URLs', async () => {
  const http = require('node:http');
  const fs = require('node:fs');
  const path = require('node:path');
  const { handle, validRewardUrl, rewardSummary } = require('../server.cjs');
  const file = path.join(__dirname, '..', 'data', 'rewards.json');
  const backup = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const server = http.createServer(handle);
  const wallet = '0x1111111111111111111111111111111111111111';
  assert.equal(validRewardUrl({ hosts: ['x.com', 'www.x.com'] }, 'https://x.com/user/status/123'), true);
  assert.equal(validRewardUrl({ hosts: ['x.com', 'www.x.com'] }, 'https://youtube.com/watch?v=123'), false);
  assert.equal(validRewardUrl({ hosts: ['instagram.com'] }, 'http://instagram.com/p/abc'), false);
  const summaryCheck = rewardSummary(wallet, { submissions: [{ wallet, taskId: 'instagram_post', reward: 30, status: 'pending_verification' }] });
  assert.equal(summaryCheck.maxJimi, 115); assert.equal(summaryCheck.approvedJimi, 0);
  try {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const submit = (taskId, contentUrl) => fetch(`${base}/api/rewards/submit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ wallet, taskId, contentUrl }) });
    const first = await submit('instagram_post', 'https://www.instagram.com/p/jimi-campaign-test/');
    assert.equal(first.status, 201);
    const duplicateTask = await submit('instagram_post', 'https://www.instagram.com/p/another-post/');
    assert.equal(duplicateTask.status, 409);
    const duplicateUrl = await submit('instagram_story', 'https://www.instagram.com/p/jimi-campaign-test/');
    assert.equal(duplicateUrl.status, 409);
    const snapshot = await (await fetch(`${base}/api/rewards?wallet=${wallet}`)).json();
    assert.equal(snapshot.summary.maxJimi, 115);
    assert.equal(snapshot.summary.submitted, 1);
    assert.equal(snapshot.payoutEnabled, false);
  } finally {
    server.close();
    if (backup === null) { if (fs.existsSync(file)) fs.unlinkSync(file); }
    else fs.writeFileSync(file, backup);
  }
});


test('wallet RPC fallback only proxies validated read-only BSC balance calls', async () => {
  const http = require('node:http');
  const { handle } = require('../server.cjs');
  const originalFetch = global.fetch;
  const server = http.createServer(handle);
  try {
    global.fetch = async (_url, init) => {
      const payload = JSON.parse(init.body);
      assert.equal(payload.method, 'eth_getBalance');
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x16345785d8a0000' }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const ok = await originalFetch(`${base}/api/wallet/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'eth_getBalance', params: ['0x1111111111111111111111111111111111111111', 'latest'] }) });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).result, '0x16345785d8a0000');
    const denied = await originalFetch(`${base}/api/wallet/rpc`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'eth_sendTransaction', params: [] }) });
    assert.equal(denied.status, 403);
  } finally {
    global.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
  }
});
