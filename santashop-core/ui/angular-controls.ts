import {
	Directive,
	ElementRef,
	contentChild,
	inject,
	input,
	output,
	AfterViewInit,
	OnDestroy,
} from '@angular/core';
import { NgControl, Validators } from '@angular/forms';

@Directive({
	selector: 'shop-field[coreLabel]',
	host: {
		'[attr.label]': 'coreLabel()',
		'[attr.required]': 'control()?.control?.hasValidator(required) ? "" : null',
		'[attr.error]': 'control()?.invalid && control()?.touched ? (errorText() ?? "") : null',
	},
})
export class FieldDirective {
	public readonly coreLabel = input.required<string>();
	public readonly errorText = input<string | undefined>();
	protected readonly control = contentChild(NgControl);
	protected readonly required = Validators.required;
}

@Directive({
	selector: 'dialog[coreDialog]',
	host: { '(cancel)': 'cancel($event)', '(click)': 'backdrop($event)' },
})
export class DialogDirective implements AfterViewInit, OnDestroy {
	private readonly dialog = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;
	private opener: Element | null = null;
	public readonly canDismiss = input(true);
	public readonly dismiss = output<void>();

	public ngAfterViewInit(): void {
		this.opener = document.activeElement;
		this.dialog.showModal();
	}

	public ngOnDestroy(): void {
		// Angular can remove the dialog before close() returns focus to its opener.
		this.dialog.close();
		if (document.activeElement === document.body && this.opener instanceof HTMLElement) this.opener.focus();
	}

	protected cancel(event: Event): void {
		event.preventDefault();
		if (this.canDismiss()) this.dismiss.emit();
	}

	protected backdrop(event: MouseEvent): void {
		if (event.target === this.dialog) this.cancel(event);
	}
}
