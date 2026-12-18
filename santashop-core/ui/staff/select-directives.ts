import { Directive, ElementRef, Input, inject, input, output } from '@angular/core';
import type { ShopOption, ShopSelect } from './select';

@Directive({ selector: 'shop-option[coreValue]' })
export class OptionDirective {
	private readonly option = inject<ElementRef<ShopOption>>(ElementRef).nativeElement;

	@Input({ required: true }) public set coreValue(value: unknown) {
		this.option.value = value;
	}
}

@Directive({
	selector: 'shop-select[coreLabel]',
	host: {
		'[attr.label]': 'coreLabel()',
		'[attr.placeholder]': 'placeholder()',
		'[attr.oktext]': 'okText()',
		'[attr.canceltext]': 'cancelText()',
		'[attr.multiple]': 'multiple() ? "" : null',
		'(selectionChange)': 'choice.emit(element.value)',
	},
})
export class SelectDirective<T = string> {
	public readonly coreLabel = input.required<string>();
	public readonly placeholder = input<string>();
	public readonly okText = input.required<string>();
	public readonly cancelText = input.required<string>();
	public readonly multiple = input(false);
	protected readonly element = inject<ElementRef<ShopSelect & { value: T }>>(ElementRef).nativeElement;
	public readonly choice = output<T>();

	@Input() public set value(value: T) {
		this.element.value = value;
	}
}
