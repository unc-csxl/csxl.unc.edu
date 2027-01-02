import { Component, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { firstValueFrom } from 'rxjs';
import { ProfileService, Profile } from '../profile/profile.service';
import { Consent, OAuthService } from './oauth.service';

@Component({
  selector: 'xl-connect',
  imports: [MatButtonModule],
  styleUrls: ['./oauth.css', './connect.component.css'],
  templateUrl: './connect.component.html'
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
  readonly status = signal(
    this.route.snapshot.paramMap.get('step') === 'consent'
      ? 'Checking your permissions…'
      : 'Checking your sign-in…'
  );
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
          this.status.set('Continuing to the app…');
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
