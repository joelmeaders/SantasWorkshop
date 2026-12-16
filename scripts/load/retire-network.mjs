import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { PROJECT, CONNECTOR, assertProject } from './config.mjs';
import { GoogleClient } from './google.mjs';
import { collectRunServices } from './isolation.mjs';
import {
	compute, connectorUrl, firewallsUrl, functionsUrl, jobsUrl, networkUrl, subnetUrl, waitOperation, zones,
} from './network.mjs';

async function remove(client, url, host) {
	const operation = await client.request(url, { method: 'DELETE' });
	await waitOperation(client, operation, host, { retiring: true });
}

async function detachedServices(client) {
	const functions = await client.list(functionsUrl, 'functions');
	const services = await collectRunServices(client);
	if (!functions.length || !services.length)
		throw new Error('The active application inventory is missing.');
	if (functions.some((fn) => fn.state !== 'ACTIVE' || fn.serviceConfig?.vpcConnector === CONNECTOR)) {
		throw new Error(
			'Deploy normal test Functions and wait for ACTIVE state with no load connector before retirement.',
		);
	}
	if (services.some((service) => service.reconciling || service.template?.vpcAccess?.connector === CONNECTOR))
		throw new Error('A live Cloud Run service is changing or still uses the load connector.');

	const jobs = await client.request(jobsUrl);
	if (jobs.items?.length || jobs.metadata?.continue || jobs.unreachable?.length)
		throw new Error('Cloud Run jobs require separate retirement review.');

	const instances = await client.request(`${compute}/aggregated/instances`);
	const attached = Object.values(instances.items ?? {}).some((location) =>
		location.instances?.some((instance) =>
			instance.networkInterfaces?.some((item) => item.network === networkUrl),
		),
	);
	if (instances.nextPageToken || attached)
		throw new Error('Compute instances require separate load-network review.');
	const network = await client.request(networkUrl, { allow404: true });
	if (network?.peerings?.length)
		throw new Error('The load network has peerings that require review.');
	return services;
}

// Old isolated revisions cannot serve after removal. Protect traffic, tags and both latest roles.
async function retireRevisions(client, services) {
	let removed = 0;
	for (const service of services) {
		const traffic = [...(service.trafficStatuses ?? []), ...(service.traffic ?? [])];
		const protectedRevisions = new Set([
			service.latestReadyRevision,
			service.latestCreatedRevision,
			...traffic.map((target) => target.revision),
		].filter(Boolean).map((name) => name.split('/').at(-1)));
		const revisions = await client.list(`https://run.googleapis.com/v2/${service.name}/revisions`, 'revisions');
		for (const revision of revisions) {
			if (revision.vpcAccess?.connector !== CONNECTOR) continue;
			if (protectedRevisions.has(revision.name.split('/').at(-1)))
				throw new Error('An isolated revision still has a serving or latest role.');
			await remove(client, `https://run.googleapis.com/v2/${revision.name}`, 'run.googleapis.com');
			removed++;
			// Leave room in the regional write quota for application operations.
			await delay(2000);
		}
	}
	console.log(`Removed ${removed} non-serving isolated revisions.`);
}

async function retireZone(client, { url, suffix }) {
	const zone = await client.request(url, { allow404: true });
	if (!zone) return;
	const networks = zone.privateVisibilityConfig?.networks;
	if (zone.visibility !== 'private' || networks?.length !== 1 || networks[0].networkUrl !== networkUrl)
		throw new Error('A load DNS zone is not private to the expected network.');
	const records = await client.list(`${url}/rrsets`, 'rrsets');
	const deletions = records.filter((record) => !['NS', 'SOA'].includes(record.type));
	if (deletions.length)
		await client.request(`${url}/changes`, { method: 'POST', body: { deletions } });
	await client.request(url, { method: 'DELETE' });
	console.log(`Deleted load DNS zone: ${suffix}.`);
}

/** Retire only the named load network after every active service is detached. */
export async function retireNetwork(client) {
	assertProject(client.project);
	const services = await detachedServices(client);
	await retireRevisions(client, services);
	if (await client.request(connectorUrl, { allow404: true })) {
		await remove(client, connectorUrl, 'vpcaccess.googleapis.com');
		console.log('Deleted load-email connector.');
	}
	for (const zone of zones) await retireZone(client, zone);

	const rules = await client.list(firewallsUrl, 'items');
	for (const rule of rules) {
		if (rule.network === networkUrl) await remove(client, `${firewallsUrl}/${rule.name}`);
	}
	const subnet = await client.request(subnetUrl, { allow404: true });
	if (subnet?.network !== undefined && subnet.network !== networkUrl)
		throw new Error('The named subnet belongs to another network.');
	if (subnet) await remove(client, subnetUrl);
	if (await client.request(networkUrl, { allow404: true })) await remove(client, networkUrl);
	console.log('Deleted the isolated subnet, firewall rules, and VPC network.');
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	try {
		if (
			process.argv.length !== 5 ||
			process.argv[2] !== '--project' ||
			process.argv[4] !== '--apply'
		) {
			throw new Error(
				'Usage: node scripts/load/retire-network.mjs --project santas-workshop-test --apply',
			);
		}
		assertProject(process.argv[3]);
		await retireNetwork(new GoogleClient(PROJECT));
	} catch (error) {
		console.error(error.message);
		process.exitCode = 1;
	}
}
