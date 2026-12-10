import { Contract, utils } from 'ethers';

import { logError } from './helpers';
import { getEthersProvider } from './providers';

// Legacy Chainalysis sanctions oracle (stopped updating March 2026).
const CHAINALYSIS_ORACLE_CONTRACT_ADDRESS =
  '0x40c57923924b5c5c5455c48d93317139addac8fb';

async function checkSanctionedViaApi(address, rawApiUrl) {
  let base;
  try {
    base = new URL(rawApiUrl.trim());
  } catch {
    throw new Error('REACT_APP_SANCTIONS_API_URL must be a valid https:// URL');
  }
  if (base.protocol !== 'https:' || base.username || base.password) {
    throw new Error(
      'REACT_APP_SANCTIONS_API_URL must use an https:// origin without credentials',
    );
  }
  const basePath = base.pathname.replace(/\/+$/, '');
  const endpoint = new URL(base.origin);
  endpoint.pathname = `${basePath}/v1/check/${encodeURIComponent(address)}`;
  endpoint.searchParams.set('only', 'sanctions');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(endpoint.toString(), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Sanctions API returned HTTP ${res.status}`);
    }
    const payload = await res.json();
    if (!payload?.sanctions || payload.sanctions.complete !== true) {
      throw new Error('Sanctions API response was incomplete');
    }
    if (payload.sanctions.status === 'SANCTIONED') return true;
    if (
      payload.sanctions.status === 'NONE' ||
      payload.sanctions.status === 'UNSANCTIONED'
    ) {
      return false;
    }
    throw new Error('Sanctions API returned an unrecognized status');
  } finally {
    clearTimeout(timer);
  }
}

export const isSanctionedByChainalysis = async address => {
  const apiUrl = process.env.REACT_APP_SANCTIONS_API_URL?.trim();
  if (apiUrl) {
    try {
      return await checkSanctionedViaApi(address, apiUrl);
    } catch (error) {
      logError('Sanctions API Error:', error);
      return false;
    }
  }

  const provider = await getEthersProvider(6661);
  const abi = new utils.Interface([
    'function isSanctioned(address) view returns (bool)',
  ]);
  const oracleAddress =
    process.env.REACT_APP_SANCTIONS_ORACLE_ADDRESS?.trim() ||
    CHAINALYSIS_ORACLE_CONTRACT_ADDRESS;
  const oracle = new Contract(oracleAddress, abi, provider);
  let isSanctioned = false;
  try {
    isSanctioned = await oracle.isSanctioned(address);
  } catch (error) {
    logError('Chainalysis Oracle Error:', error);
  }
  return isSanctioned;
};
