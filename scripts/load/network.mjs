import { setTimeout as delay } from 'node:timers/promises';
import { PROJECT, REGION, NETWORK, CONNECTORS, CONNECTOR, GOOGLE_API_RANGE } from './config.mjs';
import settings from './network.json' with { type: 'json' };

export const compute = `https://compute.googleapis.com/compute/v1/projects/${PROJECT}`;
// Compute returns resource references using its legacy canonical hostname.
export const networkUrl = `https://www.googleapis.com/compute/v1/projects/${PROJECT}/global/networks/${NETWORK}`;
export const subnets = `${compute}/regions/${REGION}/subnetworks`;
export const subnetUrl = `${subnets}/${NETWORK}`;
export const connectorsUrl = `https://vpcaccess.googleapis.com/v1/${CONNECTORS}`;
export const connectorUrl = `https://vpcaccess.googleapis.com/v1/${CONNECTOR}`;
export const firewallsUrl = `${compute}/global/firewalls`;
export const functionsUrl = `https://cloudfunctions.googleapis.com/v2/projects/${PROJECT}/locations/-/functions`;
export const jobsUrl = `https://run.googleapis.com/apis/run.googleapis.com/v1/namespaces/${PROJECT}/jobs`;
export const zonesUrl = `https://dns.googleapis.com/dns/v1/projects/${PROJECT}/managedZones`;
export const zones = Object.entries(settings.domains).map(([suffix, domain]) => {
	const name = `${NETWORK}-${suffix}`;
	return { name, suffix, domain, url: `${zonesUrl}/${name}` };
});
export const subnetRange = settings.connectorSubnet;

export const FIREWALL_RULES = [
	{
		name: `${NETWORK}-google`,
		priority: 80,
		destinationRanges: [GOOGLE_API_RANGE],
		allowed: [{ IPProtocol: 'tcp', ports: ['443'] }],
	},
	{
		name: `${NETWORK}-infrastructure`,
		priority: 80,
		destinationRanges: [settings.connectorInfrastructure],
		allowed: [
			{ IPProtocol: 'tcp', ports: ['667'] },
			{ IPProtocol: 'udp', ports: ['665-666'] },
			{ IPProtocol: 'icmp' },
		],
	},
	{
		name: `${NETWORK}-deny`,
		priority: 90,
		destinationRanges: ['0.0.0.0/0'],
		denied: [{ IPProtocol: 'all' }],
	},
	{
		name: `${NETWORK}-deny-ipv6`,
		priority: 90,
		destinationRanges: ['::/0'],
		denied: [{ IPProtocol: 'all' }],
	},
].map((rule) => ({
	...rule,
	network: networkUrl,
	direction: 'EGRESS',
	disabled: false,
	logConfig: { enable: true, metadata: 'EXCLUDE_ALL_METADATA' },
}));

export async function waitOperation(client, operation, host = 'compute.googleapis.com', { retiring = false } = {}) {
	if (!operation) return;
	const label = retiring ? 'Retirement' : 'Infrastructure';
	function finished(state) {
		if (state.error) throw new Error(`${label} operation failed: ${JSON.stringify(state.error)}`);
		return state.status === 'DONE' || state.done;
	}
	if (finished(operation)) return;
	const version = host === 'run.googleapis.com' ? 'v2' : 'v1';
	const url = operation.selfLink ?? `https://${host}/${version}/${operation.name}`;
	for (let attempt = 0; attempt < 180; attempt++) {
		if (finished(await client.request(url))) return;
		if (attempt % 6 === 0) console.log(retiring
			? 'Waiting for the test infrastructure deletion to finish.'
			: 'Waiting for test network infrastructure operation.');
		await delay(retiring ? 5000 : 10_000);
	}
	throw new Error(retiring
		? 'Infrastructure deletion did not finish within 15 minutes. Recheck the live operation before retrying.'
		: 'Infrastructure operation did not finish within 30 minutes.');
}
