import { formatEther, formatUnits, parseAbiItem } from 'viem'
import { client, ABSCAN_API } from './chain.js'

const SESSION_KEY_VALIDATOR = '0x34ca1501FAE231cC2ebc995CE013Dbe882d7d081'

const ERC20_ABI = [
  { name: 'symbol',    type: 'function', stateMutability: 'view', inputs: [],                                             outputs: [{ type: 'string' }] },
  { name: 'name',      type: 'function', stateMutability: 'view', inputs: [],                                             outputs: [{ type: 'string' }] },
  { name: 'decimals',  type: 'function', stateMutability: 'view', inputs: [],                                             outputs: [{ type: 'uint8' }]  },
  { name: 'allowance', type: 'function', stateMutability: 'view', inputs: [{ type: 'address' }, { type: 'address' }],    outputs: [{ type: 'uint256' }] }
]

const APPROVAL_EVENT = parseAbiItem(
  'event Approval(address indexed owner, address indexed spender, uint256 value)'
)

// ── Abscan helper ──────────────────────────────────────────────────────────────

async function abscanFetch(params) {
  try {
    const url = new URL(ABSCAN_API)
    for (const [k, v] of Object.entries({ apikey: 'freekey', ...params })) {
      url.searchParams.set(k, String(v))
    }
    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(15_000) })
    const json = await res.json()
    if (json.status === '1') return json.result   // string | array | object
    return null
  } catch {
    return null
  }
}

// ── Chunked getLogs ────────────────────────────────────────────────────────────

async function getLogsChunked(params, chunkSize = 2_000_000n, fromBlock = null) {
  let latest
  try {
    latest = await client.getBlockNumber()
  } catch {
    return []
  }

  // Default: last 10M blocks (~30 days at Abstract's ~0.27s block time)
  const start = fromBlock ?? (latest > 10_000_000n ? latest - 10_000_000n : 0n)
  const allLogs = []

  for (let from = start; from <= latest; from += chunkSize) {
    const to = from + chunkSize - 1n > latest ? latest : from + chunkSize - 1n
    try {
      const chunk = await client.getLogs({ ...params, fromBlock: from, toBlock: to })
      allLogs.push(...chunk)
    } catch {
      // Skip failed chunks silently
    }
  }

  return allLogs
}

// ── Exported queries ───────────────────────────────────────────────────────────

export async function getWalletOverview(address) {
  const [balance, txCount, code] = await Promise.all([
    client.getBalance({ address }),
    client.getTransactionCount({ address }),
    client.getCode({ address }).catch(() => null)
  ])

  const isContract = !!(code && code !== '0x')

  return {
    address,
    ethBalance: parseFloat(formatEther(balance)).toFixed(6),
    txCount,
    isContract,
    walletType: isContract ? 'Smart Contract (AGW)' : 'EOA (Externally Owned)'
  }
}

export async function getTokenBalances(address) {
  const transfers = await abscanFetch({
    module: 'account', action: 'tokentx',
    address, sort: 'desc', page: 1, offset: 200
  })
  if (!Array.isArray(transfers)) return []

  // Unique tokens
  const seen = new Set()
  const uniqueTokens = transfers.filter(t => {
    const k = t.contractAddress.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })

  const tokens = []
  await Promise.allSettled(uniqueTokens.map(async (t) => {
    const raw = await abscanFetch({
      module: 'account', action: 'tokenbalance',
      contractaddress: t.contractAddress, address
    })
    const balance = BigInt(raw ?? '0')
    if (balance === 0n) return
    const dec = parseInt(t.tokenDecimal || '18')
    tokens.push({
      address: t.contractAddress,
      symbol: t.tokenSymbol || '???',
      name: t.tokenName || 'Unknown',
      decimals: dec,
      balance: parseFloat(formatUnits(balance, dec)).toLocaleString(undefined, { maximumFractionDigits: 4 })
    })
  }))

  return tokens.sort((a, b) => a.symbol.localeCompare(b.symbol))
}

export async function getTokenApprovals(address) {
  const logs = await getLogsChunked({
    event: APPROVAL_EVENT,
    args: { owner: address }
  }, 2_000_000n, 0n)
  if (logs.length === 0) return []

  // Keep most recent log per (token, spender)
  const map = new Map()
  for (const log of logs) {
    const key = `${log.address.toLowerCase()}:${log.args.spender.toLowerCase()}`
    const prev = map.get(key)
    if (!prev || log.blockNumber > prev.blockNumber) map.set(key, log)
  }

  const approvals = []
  await Promise.allSettled([...map.values()].map(async (log) => {
    const tokenAddr = log.address
    const spender   = log.args.spender

    const [allowanceR, symbolR, decimalsR, nameR] = await Promise.allSettled([
      client.readContract({ address: tokenAddr, abi: ERC20_ABI, functionName: 'allowance', args: [address, spender] }),
      client.readContract({ address: tokenAddr, abi: ERC20_ABI, functionName: 'symbol' }),
      client.readContract({ address: tokenAddr, abi: ERC20_ABI, functionName: 'decimals' }),
      client.readContract({ address: tokenAddr, abi: ERC20_ABI, functionName: 'name' })
    ])

    const allowance = allowanceR.status === 'fulfilled' ? allowanceR.value : 0n
    if (allowance === 0n) return

    const sym  = symbolR.status   === 'fulfilled' ? symbolR.value   : '???'
    const dec  = decimalsR.status === 'fulfilled' ? decimalsR.value : 18
    const nm   = nameR.status     === 'fulfilled' ? nameR.value     : 'Unknown Token'

    const UNLIMITED_THRESHOLD = 2n ** 128n
    const isUnlimited = allowance >= UNLIMITED_THRESHOLD

    approvals.push({
      tokenAddress: tokenAddr,
      tokenSymbol: sym,
      tokenName: nm,
      tokenDecimals: dec,
      spender,
      allowance,
      allowanceFormatted: isUnlimited
        ? 'Unlimited'
        : parseFloat(formatUnits(allowance, dec)).toLocaleString(undefined, { maximumFractionDigits: 4 }),
      isUnlimited,
      blockNumber: log.blockNumber
    })
  }))

  return approvals.sort((a, b) => {
    if (a.isUnlimited !== b.isUnlimited) return a.isUnlimited ? -1 : 1
    return a.tokenSymbol.localeCompare(b.tokenSymbol)
  })
}

export async function getRecentTransactions(address) {
  const [txs, tokenTxs, internalTxs] = await Promise.all([
    abscanFetch({ module: 'account', action: 'txlist',         address, sort: 'desc', page: 1, offset: 25 }),
    abscanFetch({ module: 'account', action: 'tokentx',        address, sort: 'desc', page: 1, offset: 25 }),
    abscanFetch({ module: 'account', action: 'txlistinternal', address, sort: 'desc', page: 1, offset: 25 })
  ])

  const addr = address.toLowerCase()

  const normal = Array.isArray(txs) ? txs.map(tx => ({
    hash: tx.hash,
    from: tx.from,
    to: tx.to,
    value: formatEther(BigInt(tx.value || '0')),
    timestamp: new Date(parseInt(tx.timeStamp) * 1000),
    isError: tx.isError === '1',
    isContractCall: !!(tx.input && tx.input !== '0x'),
    isOutgoing: tx.from?.toLowerCase() === addr,
    tokenSymbol: null,
    tokenValue: null
  })) : []

  const internal = Array.isArray(internalTxs) ? internalTxs.map(tx => ({
    hash: tx.hash,
    from: tx.from,
    to: tx.to,
    value: formatEther(BigInt(tx.value || '0')),
    timestamp: new Date(parseInt(tx.timeStamp) * 1000),
    isError: tx.isError === '1',
    isContractCall: true,
    isOutgoing: tx.from?.toLowerCase() === addr,
    tokenSymbol: null,
    tokenValue: null
  })) : []

  const tokenTransfers = Array.isArray(tokenTxs) ? tokenTxs.map(tx => ({
    hash: tx.hash,
    from: tx.from,
    to: tx.to,
    value: '0',
    timestamp: new Date(parseInt(tx.timeStamp) * 1000),
    isError: false,
    isContractCall: true,
    isOutgoing: tx.from?.toLowerCase() === addr,
    tokenSymbol: tx.tokenSymbol,
    tokenValue: parseFloat(formatUnits(BigInt(tx.value || '0'), parseInt(tx.tokenDecimal || '18'))).toLocaleString('en-US', { maximumFractionDigits: 4 })
  })) : []

  // Merge all three by hash
  const byHash = new Map()
  for (const tx of [...internal, ...normal]) byHash.set(tx.hash, tx)
  for (const tx of tokenTransfers) {
    if (byHash.has(tx.hash)) {
      const existing = byHash.get(tx.hash)
      if (!existing.tokenSymbol) {
        existing.tokenSymbol = tx.tokenSymbol
        existing.tokenValue  = tx.tokenValue
      }
    } else {
      byHash.set(tx.hash, tx)
    }
  }

  return [...byHash.values()]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 10)
}

export async function getInteractedContracts(address) {
  const [txs, internalTxs] = await Promise.all([
    abscanFetch({ module: 'account', action: 'txlist',         address, sort: 'desc', page: 1, offset: 200 }),
    abscanFetch({ module: 'account', action: 'txlistinternal', address, sort: 'desc', page: 1, offset: 200 })
  ])

  const addr = address.toLowerCase()
  const allTxs = [
    ...(Array.isArray(txs)         ? txs         : []),
    ...(Array.isArray(internalTxs) ? internalTxs : [])
  ]

  if (!allTxs.length) return []

  const map = new Map()
  for (const tx of allTxs) {
    // For internal txs the wallet is calling another contract (outgoing internal call)
    const to = tx.to?.toLowerCase()
    if (!to || to === addr) continue

    if (!map.has(to)) {
      map.set(to, {
        address: tx.to,
        lastSeen: new Date(parseInt(tx.timeStamp) * 1000),
        txCount: 1
      })
    } else {
      map.get(to).txCount++
    }
  }

  return [...map.values()]
    .sort((a, b) => b.txCount - a.txCount)
    .slice(0, 8)
}

// ── AGW Session Keys ───────────────────────────────────────────────────────────

function formatSessionLimit(feeLimit) {
  const { limitType, limit, period } = feeLimit
  if (limitType === 0) return 'Unlimited'
  const eth = parseFloat(formatEther(limit))
  if (limitType === 1) return `${eth} ETH lifetime`
  const secs = Number(period)
  const unit = secs >= 86400
    ? `${Math.floor(secs / 86400)}d`
    : secs >= 3600
    ? `${Math.floor(secs / 3600)}h`
    : `${Math.floor(secs / 60)}m`
  return `${eth} ETH / ${unit}`
}

export async function getSessionKeys(address) {
  const { SessionKeyValidatorAbi } = await import(
    '@abstract-foundation/agw-client/dist/esm/abis/SessionKeyValidator.js'
  )

  const sessionCreatedEvent = SessionKeyValidatorAbi.find(
    e => e.type === 'event' && e.name === 'SessionCreated'
  )
  const sessionRevokedEvent = SessionKeyValidatorAbi.find(
    e => e.type === 'event' && e.name === 'SessionRevoked'
  )

  // Start from block 0 — full history needed to find all active (non-revoked) sessions
  const [createdLogs, revokedLogs] = await Promise.all([
    getLogsChunked({ address: SESSION_KEY_VALIDATOR, event: sessionCreatedEvent, args: { account: address } }, 2_000_000n, 0n),
    getLogsChunked({ address: SESSION_KEY_VALIDATOR, event: sessionRevokedEvent, args: { account: address } }, 2_000_000n, 0n)
  ])

  const revokedHashes = new Set(revokedLogs.map(l => l.args.sessionHash))
  const now = BigInt(Math.floor(Date.now() / 1000))

  const sessions = []
  for (const log of createdLogs) {
    const hash = log.args.sessionHash
    if (revokedHashes.has(hash)) continue

    const spec = log.args.sessionSpec
    if (spec.expiresAt < now) continue  // expired

    sessions.push({
      sessionHash: hash,
      signer: spec.signer,
      expiresAt: new Date(Number(spec.expiresAt) * 1000),
      feeLimit: formatSessionLimit(spec.feeLimit),
      callPoliciesCount: spec.callPolicies.length,
      transferPoliciesCount: spec.transferPolicies.length
    })
  }

  return sessions.sort((a, b) => a.expiresAt - b.expiresAt)
}
