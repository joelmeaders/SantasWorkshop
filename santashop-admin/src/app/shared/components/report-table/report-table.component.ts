import { ReportTable, type ReportColumns, type ReportRows } from './report-table';
import { AdminTextPipe } from '../../preferences/admin-text.pipe';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { ReportCell } from '../../helpers/report-export';

@Component({
	selector: 'admin-report-table',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [AdminTextPipe, NgTemplateOutlet],
	template: `
		@let title = caption() | adminText;
		<button class="shop-button" type="button" data-fill="outline" (click)="table.download()" [disabled]="!rows().length">
			{{ 'Download {{v0}} CSV' | adminText: { v0: title } }}
		</button>
		<ng-template #reportRow let-cells>
			<tr>
				@for (cell of cells; track $index) {
					@if ($first) {
						<th scope="row">
							{{ table.displayCell(cell, $index) }}
							@if (table.description(cell); as explanation) {
								<small class="label-description">{{ explanation | adminText }}</small>
							}
						</th>
					} @else {
						<td>{{ table.displayCell(cell, $index) }}</td>
					}
				}
			</tr>
		</ng-template>
		<div class="table-scroll" role="region" [attr.aria-label]="title" tabindex="0">
			<table>
				<caption>{{ title }}</caption>
				<thead>
					<tr>
						@for (column of columns(); track $index) {
							<th scope="col">
								{{ table.cellValue(column) | adminText }}
								@if (table.description(column); as explanation) {
									<small class="label-description">{{ explanation | adminText }}</small>
								}
							</th>
						}
					</tr>
				</thead>
				<tbody>
					@for (row of displayRows() ?? rows(); track $index) {
						<ng-container *ngTemplateOutlet="reportRow; context: { $implicit: row }" />
					} @empty {
						<tr><td [attr.colspan]="columns().length">{{ emptyText() | adminText }}</td></tr>
					}
				</tbody>
				@if (totals(); as total) {
					<tfoot>
						<ng-container *ngTemplateOutlet="reportRow; context: { $implicit: total }" />
					</tfoot>
				}
			</table>
		</div>
	`,
	styles: `
		:host {
			display: block;
			margin: 1rem 0;
		}
		.table-scroll {
			overflow-x: auto;
			border: 1px solid var(--admin-border);
			border-radius: 10px;
			background: var(--admin-surface);
		}
		table {
			border-collapse: collapse;
			width: 100%;
		}
		caption {
			font-size: 1rem;
			font-weight: 600;
			text-align: start;
			padding: 0.75rem;
		}
		th,
		td {
			padding: 0.65rem 0.75rem;
			text-align: start;
			border-bottom: 1px solid var(--admin-border);
			vertical-align: top;
		}
		.label-description {
			display: block;
			margin-top: 0.25rem;
			font-size: 0.8125rem;
			font-weight: 400;
			line-height: 1.4;
			color: var(--shop-text-color, #222);
			max-width: 32rem;
		}
		thead,
		tfoot {
			background: var(--shop-color-light, #f4f5f8);
		}
	`,
})
export class ReportTableComponent {

	public readonly caption = input.required<string>();
	public readonly columns = input.required<ReportColumns>();
	public readonly rows = input.required<ReportRows>();
	public readonly displayRows = input<ReportRows>();
	public readonly totals = input<readonly ReportCell[]>();
	public readonly filename = input.required<string>();
	public readonly emptyText = input('No data in this report.');
	public readonly exportContext = input<ReportRows>([]);
	protected readonly table = new ReportTable(this);
}
