import { Injectable } from '@angular/core';
import { AdminCallables } from '../../../../shared/services/admin-callables';
import {
	GetOwnerExportUrlResponse,
	GetOwnerOperationRequest,
	OwnerOperation,
	PreviewOwnerOperationRequest,
	PreviewOwnerOperationResponse,
	StartOwnerOperationRequest,
	StartOwnerOperationResponse,
} from '@santashop/models';

export const OWNER_OPERATION_POLL_MS = 5_000;

@Injectable({ providedIn: 'root' })
export class OwnerOperationsService extends AdminCallables {
	public preview(request: PreviewOwnerOperationRequest): Promise<PreviewOwnerOperationResponse> {
		return this.invoke('callablePreviewOwnerOperation', request);
	}

	public start(request: StartOwnerOperationRequest): Promise<StartOwnerOperationResponse> {
		return this.invoke('callableStartOwnerOperation', request);
	}

	public get(operationId: string): Promise<OwnerOperation> {
		return this.invoke('callableGetOwnerOperation', { operationId } satisfies GetOwnerOperationRequest);
	}

	public getExportUrl(operationId: string): Promise<GetOwnerExportUrlResponse> {
		return this.invoke('callableGetOwnerExportUrl', { operationId } satisfies GetOwnerOperationRequest);
	}
}
