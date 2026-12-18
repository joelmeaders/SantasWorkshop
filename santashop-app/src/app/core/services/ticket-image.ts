import { computed, inject, resource, type Signal } from '@angular/core';
import { StorageWrapper } from '@santashop/core';
import type { Registration } from '@santashop/models';

export function ticketImage(record: Signal<Registration | undefined>): Signal<string | undefined> {
	const storage = inject(StorageWrapper);
	const image = resource({
		params: () => record()?.qrCodeStoragePath || undefined,
		loader: ({ params }) => storage.getDownloadUrl(params),
	});
	return computed(() => image.hasValue() ? image.value() : undefined);
}
