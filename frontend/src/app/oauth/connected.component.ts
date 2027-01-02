import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ProfileService } from '../profile/profile.service';
import { Connections, OAuthService } from './oauth.service';

@Component({
  selector: 'xl-connected',
  imports: [MatButtonModule, RouterLink],
  styleUrl: './oauth.css',
  template: ` <main class="narrow">
    <a mat-button routerLink="/profile">Back to profile</a>
    <h1>Connected apps</h1>
    <p>
      Revoking access stops profile reads and requires your approval the next
      time you sign in to that app. It won't erase information the app already
      saved or sign you out of it.
    </p>
    @if (error()) {
      <p role="alert">Unable to load or update connections. Try again later.</p>
    }
    @for (app of apps(); track app.client_id) {
      <section class="row top">
        <div class="grow">
          <h2>{{ app.name }}</h2>
          <code>{{ app.client_id }}</code>
        </div>
        <button
          mat-stroked-button
          [disabled]="busy()"
          (click)="revoke(app.client_id)">
          Revoke access
        </button>
      </section>
    } @empty {
      @if (!busy() && !error()) {
        <section>You have no connected apps.</section>
      }
    }
    @if (page()) {
      <button mat-button [disabled]="busy()" (click)="load()">Load more</button>
    }
  </main>`
})
export class ConnectedComponent {
  private profiles = inject(ProfileService);
  private api = inject(OAuthService);
  readonly apps = signal<Connections['apps']>([]);
  readonly page = signal('');
  readonly error = signal(false);
  readonly busy = signal(false);

  constructor() {
    void this.load();
  }

  async load() {
    this.busy.set(true);
    try {
      if (!(await firstValueFrom(this.profiles.profile$))?.oauth_issuer)
        throw new Error();
      const data = await this.api.connections(this.page());
      this.apps.update((list) =>
        Array.from(
          new Map(
            [...list, ...data.apps].map((app) => [app.client_id, app])
          ).values()
        )
      );
      this.page.set(data.next ?? '');
    } catch {
      this.error.set(true);
    } finally {
      this.busy.set(false);
    }
  }

  async revoke(id: string) {
    this.busy.set(true);
    try {
      await this.api.revoke(id);
      this.apps.update((list) => list.filter((app) => app.client_id !== id));
    } catch {
      this.error.set(true);
    } finally {
      this.busy.set(false);
    }
  }
}
