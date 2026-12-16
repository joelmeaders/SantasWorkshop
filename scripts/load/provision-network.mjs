import { pathToFileURL } from 'node:url';
import { PROJECT, NETWORK, CONNECTOR_ID, GOOGLE_API_IPS, assertProject } from './config.mjs';
import { GoogleClient } from './google.mjs';
import {
	compute, connectorsUrl, connectorUrl, FIREWALL_RULES, firewallsUrl, networkUrl, subnetRange, subnets, subnetUrl,
	waitOperation, zones, zonesUrl,
} from './network.mjs';

export { FIREWALL_RULES, networkUrl };

async function ensure(client, url, collection, body) {
	const current = await client.request(url, { allow404: true });
	if (current) {
		console.log(`Exists: ${body.name}`);
		return current;
	}
	await waitOperation(client, await client.request(collection, { method: 'POST', body }));
	return client.request(url);
}

async function ensureZone(client, { name, url, domain }) {
	if (!(await client.request(url, { allow404: true }))) {
		await client.request(zonesUrl, {
			method: 'POST',
			body: {
				name,
				dnsName: domain,
				description: 'Google-only access for email-isolated acceptance tests.',
				visibility: 'private',
				privateVisibilityConfig: { networks: [{ networkUrl }] },
			},
		});
	}
	const records = (await client.request(`${url}/rrsets`)).rrsets ?? [];
	const additions = [domain, `*.${domain}`]
		.filter((record) => !records.some((item) => item.name === record && item.type === 'A'))
		.map((record) => ({ name: record, type: 'A', ttl: 60, rrdatas: GOOGLE_API_IPS }));
	if (additions.length) {
		await client.request(`${url}/changes`, { method: 'POST', body: { additions } });
	}
}

export async function provision(client) {
	assertProject(client.project);
	for (const api of ['compute.googleapis.com', 'vpcaccess.googleapis.com', 'dns.googleapis.com']) {
		const url = `https://serviceusage.googleapis.com/v1/projects/${PROJECT}/services/${api}`;
		if ((await client.request(url)).state !== 'ENABLED') {
			const operation = await client.request(`${url}:enable`, { method: 'POST', body: {} });
			await waitOperation(client, operation, 'serviceusage.googleapis.com');
		}
	}
	const network = await ensure(client, networkUrl, `${compute}/global/networks`, {
		name: NETWORK,
		autoCreateSubnetworks: false,
		routingConfig: { routingMode: 'REGIONAL' },
	});
	if (network.autoCreateSubnetworks || network.peerings?.length)
		throw new Error('Existing isolation network has unexpected configuration.');

	const subnet = await ensure(client, subnetUrl, subnets, {
		name: NETWORK,
		network: networkUrl,
		ipCidrRange: subnetRange,
		privateIpGoogleAccess: true,
		stackType: 'IPV4_ONLY',
	});
	if (!subnet.privateIpGoogleAccess || subnet.ipCidrRange !== subnetRange || subnet.network !== networkUrl)
		throw new Error('Existing isolation subnet differs from required configuration.');

	for (const rule of FIREWALL_RULES) {
		await ensure(client, `${firewallsUrl}/${rule.name}`, firewallsUrl, rule);
	}
	for (const zone of zones) await ensureZone(client, zone);
	if (!(await client.request(connectorUrl, { allow404: true }))) {
		const operation = await client.request(`${connectorsUrl}?connectorId=${CONNECTOR_ID}`, {
			method: 'POST',
			body: {
				subnet: { name: NETWORK, projectId: PROJECT },
				minInstances: 2,
				maxInstances: 3,
				machineType: 'e2-micro',
			},
		});
		await waitOperation(client, operation, 'vpcaccess.googleapis.com');
	}
	console.log(
		'Test network provisioned. This does not authorize load; run the full deployed isolation gate first.',
	);
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	try {
		const project = process.argv[process.argv.indexOf('--project') + 1];
		assertProject(project);
		if (!process.argv.includes('--apply'))
			throw new Error(
				'Pass --apply to provision the named test-only resources.',
			);
		await provision(new GoogleClient(project));
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
