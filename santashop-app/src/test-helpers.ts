import { ModalController } from '@santashop/core/ui';
import { type Mocked } from 'vitest';
import { createMock } from '../../test-helpers/vitest';

export function createModalControllerMock(): Mocked<ModalController> {
	return createMock<ModalController>(['create', 'dismiss', 'getTop']);
}
