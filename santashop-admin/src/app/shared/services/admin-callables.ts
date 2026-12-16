import { inject } from '@angular/core';
import { FunctionsWrapper } from '@santashop/core/admin/firestore';

export abstract class AdminCallables {
	protected readonly functions = inject(FunctionsWrapper);

	protected async invoke<Request, Response>(name: string, request: Request): Promise<Response> {
		const result = await this.functions.callableWrapper<Request, Response>(name)(request);
		return result.data;
	}
}
