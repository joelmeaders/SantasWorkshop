import { FormGroup } from '@angular/forms';
import { contactControls, type ContactControls } from '@santashop/core/customer';

export type ChangeUserInfoForm = ContactControls;
export const newChangeInfoForm = (): FormGroup<ChangeUserInfoForm> => new FormGroup(contactControls());
