/**
 * Redirect the user to the correct place upon authentication. If the user is authenticated, but has
 * not registered, we take them to the registration page. Otherwise, we attempt to take them to the
 * URL they were accessing when required to authenticated. Otherwise, we redirect them home.
 *
 * @author Kris Jordan
 * @copyright 2023
 * @license MIT
 */

import { HttpClient } from '@angular/common/http';
import { Component } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Profile } from '../profile/profile.service';
import { profileResolver } from '../profile/profile.resolver';
import { isAuthenticated } from './gate.guard';

@Component({
  template: '',
  standalone: false
})
export class GateComponent {
  public static Route = {
    path: 'gate',
    component: GateComponent,
    canActivate: [isAuthenticated],
    resolve: { profile: profileResolver }
  };

  constructor(
    private route: ActivatedRoute,
    private http: HttpClient,
    private router: Router
  ) {
    const profile = route.snapshot.data['profile'] as Profile | undefined;

    if (profile === undefined) {
      this.router.navigate(['']);
      return;
    }

    let queryParams = this.route.snapshot.queryParams as {
      continue_to?: string;
    };

    if (
      queryParams.continue_to === '/connect/resume' &&
      sessionStorage.getItem('csxl.login')
    ) {
      this.router.navigateByUrl('/connect/resume', { replaceUrl: true });
      return;
    }

    // A manually provisioned offer owner may arrive before completing registration.
    // Only resume this specific hiring link after the owner-scoped API confirms an issued offer.
    const link =
      /^\/apply\/([a-zA-Z0-9_-]+)\/(new_uta|returning_uta|gta)$/.exec(
        queryParams.continue_to ?? ''
      );
    const inbox =
      /^\/(?:profile\/ta-offers|apply\/offers)(?:\?offer=([1-9]\d*))?$/.exec(
        queryParams.continue_to ?? ''
      );
    const inboxParams = inbox?.[1] ? { offer: inbox[1] } : {};
    if (!profile.registered && profile.id != null && (link || inbox)) {
      const params: Record<string, string> = link ? { term_id: link[1] } : {};
      this.http
        .get<{ id: number }[]>('/api/hiring/offers/mine', { params })
        .subscribe({
          next: (offers) => {
            if (
              offers.length &&
              (!inbox?.[1] ||
                offers.some((offer) => offer.id === Number(inbox[1])))
            )
              this.router.navigate(
                link ? ['/apply', link[1], link[2]] : ['/profile', 'ta-offers'],
                { queryParams: inboxParams }
              );
            else this.router.navigate(['profile'], { queryParams });
          },
          error: () => this.router.navigate(['profile'], { queryParams })
        });
      return;
    }
    if (profile && profile.registered) {
      if (inbox) {
        this.router.navigate(['/profile', 'ta-offers'], {
          queryParams: inboxParams
        });
        return;
      }
      if (queryParams.continue_to) {
        let pathParts = queryParams.continue_to
          .split('/')
          .filter((s) => s != '');
        if (pathParts.length > 0) {
          this.router.navigate(pathParts);
          return;
        }
      }
      this.router.navigate(['']);
    } else {
      this.router.navigate(['profile'], { queryParams });
    }
  }
}
