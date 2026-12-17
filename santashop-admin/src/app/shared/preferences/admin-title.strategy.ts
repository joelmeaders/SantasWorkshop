import { Injectable, effect, inject, signal } from '@angular/core';
import { TitleStrategy, type RouterStateSnapshot } from '@angular/router';
import { Title } from '@angular/platform-browser';
import { AdminLanguageService } from './admin-language.service';

@Injectable()
export class AdminTitleStrategy extends TitleStrategy {
	private readonly title = inject(Title);
	private readonly language = inject(AdminLanguageService);
	private readonly source = signal('DSCS Home');

	constructor() {
		super();
		effect(() => this.title.setTitle(this.language.text(this.source())));
	}

	public override updateTitle(snapshot: RouterStateSnapshot): void {
		this.source.set(this.buildTitle(snapshot) ?? 'DSCS Home');
	}
}
