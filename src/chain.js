import { createPublicClient, http } from 'viem'

export const abstractChain = {
  id: 2741,
  name: 'Abstract',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://api.mainnet.abs.xyz'] }
  },
  blockExplorers: {
    default: {
      name: 'Abscan',
      url: 'https://abscan.org',
      apiUrl: 'https://api.abscan.org/api'
    }
  }
}

export const client = createPublicClient({
  chain: abstractChain,
  transport: http('https://api.mainnet.abs.xyz', {
    timeout: 30_000,
    retryCount: 2,
    retryDelay: 500
  })
})

export const ABSCAN_API = 'https://api.abscan.org/api'
