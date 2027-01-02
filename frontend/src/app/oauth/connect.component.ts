import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { firstValueFrom } from 'rxjs';
import { ProfileService, Profile } from '../profile/profile.service';
import { Consent, OAuthService } from './oauth.service';

@Component({
  selector: 'xl-connect',
  imports: [MatButtonModule, MatIconModule],
  styleUrl: './oauth.css',
  template: ` <main class="narrow">
    @if (error()) {
      <section role="alert">
        <h2>Sign-in could not be completed</h2>
        <p>Return to the application and start sign-in again.</p>
      </section>
    } @else if (preview(); as request) {
      <section>
        <mat-icon class="tile">badge</mat-icon>
        <h1 class="mt-4!">Sign in to {{ request.app.name }}?</h1>
        <p>Student application by {{ request.owner }}</p>
        <div class="field">
          <strong>Why this app requests access</strong>
          <p>{{ request.app.description }}</p>
        </div>
        <div class="field">
          <strong>Read your CSXL profile</strong>
          <p>
            {{ account?.first_name }} {{ account?.last_name }} ·
            {{ account?.email }}
          </p>
          <p>
            PID {{ account?.pid }} · Onyen {{ account?.onyen }} · GitHub
            {{ account?.github || 'not linked' }}
          </p>
        </div>
        <div class="field">
          <strong>Return to</strong><code>{{ request.callback }}</code>
        </div>
        <p>
          CSXL will remember your approval until you revoke access in
          <strong>Profile → Connected apps</strong>. Signing out keeps this
          permission in place.
        </p>
        <p>
          Only allow access if you trust this developer. The app can save the
          information you share.
        </p>
        <div class="buttons">
          <button
            mat-stroked-button
            [disabled]="busy()"
            (click)="decide(request, false)">
            Deny
          </button>
          <button
            mat-flat-button
            [disabled]="busy()"
            (click)="decide(request, true)">
            Allow access
          </button>
        </div>
      </section>
    } @else {
      <p role="status">Checking sign-in request…</p>
    }
  </main>`
})
export class ConnectComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private profiles = inject(ProfileService);
  private api = inject(OAuthService);
  private challenge = '';
  readonly preview = signal<Consent | null>(null);
  readonly error = signal(false);
  readonly busy = signal(false);
  account?: Profile;

  constructor() {
    void this.start();
  }

  private async start() {
    try {
      if (window.top !== window.self) throw new Error();
      const route = this.route.snapshot;
      const step = route.paramMap.get('step');
      const key = 'csxl.login';
      if (step === 'login') {
        const challenge = route.queryParamMap.get('login_challenge');
        if (!challenge) throw new Error();
        sessionStorage.setItem(key, challenge);
      }
      if (step === 'login' || step === 'resume') {
        const challenge = sessionStorage.getItem(key);
        if (!challenge) throw new Error();
        const profile = await firstValueFrom(this.profiles.profile$);
        if (!profile && step === 'login') {
          window.location.replace('/auth?continue_to=/connect/resume');
          return;
        }
        if (!profile) throw new Error();
        if (!profile.id) {
          this.router.navigateByUrl('/profile/edit?resume=oauth', {
            replaceUrl: true
          });
          return;
        }
        sessionStorage.removeItem(key);
        if (!profile.oauth_issuer) throw new Error();
        const result = await this.api.login(challenge);
        window.location.replace(result.redirect_to);
      } else if (step === 'consent') {
        this.account = await firstValueFrom(this.profiles.profile$);
        this.challenge = route.queryParamMap.get('consent_challenge') ?? '';
        if (!this.account?.oauth_issuer || !this.challenge) throw new Error();
        const result = await this.api.inspect(this.challenge);
        if ('redirect_to' in result) {
          window.location.replace(result.redirect_to);
          return;
        }
        this.preview.set(result);
      } else {
        throw new Error();
      }
    } catch {
      this.error.set(true);
    }
  }

  async decide(request: Consent, allow: boolean) {
    if (!this.account?.id || this.busy()) return;
    this.busy.set(true);
    try {
      const result = await this.api.decide(
        this.challenge,
        request,
        this.account.id,
        allow
      );
      window.location.replace(result.redirect_to);
    } catch {
      this.error.set(true);
    }
  }
}
