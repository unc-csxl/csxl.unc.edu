import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ProfileService } from '../profile/profile.service';
import { Application, AppForm, OAuthService } from './oauth.service';

@Component({
  selector: 'xl-developer',
  imports: [FormsModule, MatButtonModule, MatIconModule],
  templateUrl: './developer.component.html',
  styleUrl: './oauth.css'
})
export class DeveloperComponent {
  private api = inject(OAuthService);
  private profiles = inject(ProfileService);
  private router = inject(Router);
  private snackbar = inject(MatSnackBar);
  readonly apps = signal<Application[]>([]);
  readonly current = signal<Application | null>(null);
  readonly view = signal<'list' | 'settings' | 'form'>('list');
  readonly confirmation = signal<'reset' | 'delete' | null>(null);
  readonly secret = signal<string | null>(null);
  readonly reveal = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly ready = signal(false);
  readonly issuer = () => this.profiles.profile()?.oauth_issuer;
  form: AppForm = {
    name: '',
    description: '',
    kind: 'server',
    redirect_uris: ['']
  };

  constructor() {
    void this.load();
  }

  async load() {
    await firstValueFrom(this.profiles.profile$);
    if (!this.profiles.developerMode()) {
      this.router.navigateByUrl('/profile');
      return;
    }
    await this.request(async () => {
      this.apps.set(await this.api.list());
      this.ready.set(true);
    });
  }

  private async request(work: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await work();
    } catch {
      this.error.set(
        'Could not complete this request. Check your settings and try again.'
      );
    } finally {
      this.busy.set(false);
    }
  }

  clearSecret() {
    this.secret.set(null);
    this.reveal.set(false);
  }

  show(app: Application | null) {
    this.clearSecret();
    this.confirmation.set(null);
    this.error.set('');
    this.current.set(app);
    this.view.set(app ? 'settings' : 'list');
  }

  edit(app: Application | null) {
    this.show(app);
    this.form = {
      name: app?.name ?? '',
      description: app?.description ?? '',
      kind: app?.kind ?? 'server',
      redirect_uris: app ? [...app.redirect_uris] : ['']
    };
    this.view.set('form');
  }

  async save() {
    const app = this.current();
    const data = {
      ...this.form,
      name: this.form.name.trim(),
      description: this.form.description.trim(),
      redirect_uris: this.form.redirect_uris.map((x) => x.trim())
    };
    if (data.name.length < 2 || data.description.length < 5) {
      this.error.set(
        'Add an app name and describe how your app will use the profile.'
      );
      return;
    }
    try {
      const urls = data.redirect_uris.map((value) => new URL(value));
      if (
        new Set(data.redirect_uris).size !== urls.length ||
        urls.some(
          (url, i) =>
            url.origin !== urls[0].origin ||
            url.href !== data.redirect_uris[i] ||
            !/^https?:\/\/[a-z0-9.-]+(:[0-9]+)?\/[a-zA-Z0-9._~/-]*$/.test(
              url.href
            ) ||
            (['localhost', '127.0.0.1'].includes(url.hostname)
              ? !url.port
              : url.protocol !== 'https:')
        )
      )
        throw new Error();
    } catch {
      this.error.set(
        'Use unique, exact HTTPS paths on one domain or localhost with a port. Omit query strings and fragments.'
      );
      return;
    }
    await this.request(async () => {
      if (app) {
        const updated = await this.api.edit(app.client_id, data);
        this.apps.update((list) =>
          list.map((x) => (x.client_id === app.client_id ? updated : x))
        );
        this.show(updated);
        this.notice('Settings saved');
      } else {
        const created = await this.api.create(data);
        this.apps.update((list) => [created.app, ...list]);
        this.show(created.app);
        this.secret.set(created.secret);
        if (!created.secret) this.notice('Application created');
      }
    });
  }

  async confirm(app: Application) {
    await this.request(async () => {
      if (this.confirmation() === 'delete') {
        await this.api.remove(app.client_id);
        this.apps.update((list) =>
          list.filter((x) => x.client_id !== app.client_id)
        );
        this.show(null);
        this.notice('Application deleted');
      } else if (this.confirmation() === 'reset') {
        const credentials = await this.api.reset(app.client_id);
        this.show(credentials.app);
        this.secret.set(credentials.secret);
      }
    });
  }

  async copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      this.notice('Copied to clipboard');
    } catch {
      this.notice('Select the value and copy it manually.');
    }
  }

  private notice(text: string) {
    this.snackbar.open(text, 'Dismiss', { duration: 2400 });
  }
}
