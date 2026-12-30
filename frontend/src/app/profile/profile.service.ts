import { HttpClient } from '@angular/common/http';
import {
  Injectable,
  Signal,
  WritableSignal,
  computed,
  signal
} from '@angular/core';
import { Observable, ReplaySubject, Subject, tap } from 'rxjs';
import { AuthenticationService } from '../authentication.service';

export interface Permission {
  id?: number;
  action: string;
  resource: string;
}

export interface PendingTAOffer {
  id: number;
  course: string;
  deadline: string;
}

export interface Profile {
  id: number | null;
  pid: number;
  onyen: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  pronouns: string | null;
  github: string | null;
  github_id: number | null;
  github_avatar: string | null;
  registered: boolean;
  oauth_issuer?: string;
  role: number;
  permissions: Permission[];
  accepted_community_agreement: boolean;
  bio: string | null;
  linkedin: string | null;
  website: string | null;
}

export interface PersonalProfile extends Profile {
  pending_ta_offers: PendingTAOffer[];
}

export interface PublicProfile {
  id: number;
  onyen: string;
  first_name: string;
  last_name: string;
  pronouns: string;
  email: string;
  github_avatar: string | null;
  github: string | null;
  bio: string | null;
  linkedin: string | null;
  website: string | null;
}

@Injectable({
  providedIn: 'root'
})
export class ProfileService {
  // TODO: Fully complete signal migration for profile service
  private profileSignal: WritableSignal<PersonalProfile | undefined> =
    signal(undefined);
  public profile = this.profileSignal.asReadonly();

  // A device-local navigation preference, never an authorization grant.
  private developerPreference = signal(false);
  readonly developerMode = computed(() =>
    Boolean(this.profile()?.oauth_issuer && this.developerPreference())
  );

  setDeveloperMode(enabled: boolean): void {
    const id = this.profile()?.id;
    if (!id || !this.profile()?.oauth_issuer) return;
    this.developerPreference.set(enabled);
    localStorage.setItem('csxl.developer.' + id, String(enabled));
  }

  private profileSubject: Subject<PersonalProfile | undefined> =
    new ReplaySubject(1);
  public profile$: Observable<PersonalProfile | undefined> =
    this.profileSubject.asObservable();

  constructor(
    protected http: HttpClient,
    protected auth: AuthenticationService
  ) {
    this.auth.isAuthenticated$.subscribe((isAuthenticated) =>
      this.refreshProfile(isAuthenticated)
    );
  }

  private refreshProfile(isAuthenticated: boolean) {
    if (isAuthenticated) {
      this.http.get<PersonalProfile>('/api/profile').subscribe({
        next: (profile) => this.setProfile(profile),
        error: () => this.setProfile(undefined)
      });
    } else {
      this.setProfile(undefined);
    }
  }

  removeAnsweredTAOffer(id: number): void {
    const profile = this.profile();
    if (profile?.pending_ta_offers?.some((offer) => offer.id === id)) {
      this.setProfile({
        ...profile,
        pending_ta_offers: profile.pending_ta_offers.filter(
          (offer) => offer.id !== id
        )
      });
    }
  }

  private setProfile(profile: PersonalProfile | undefined) {
    this.developerPreference.set(
      !!profile?.oauth_issuer &&
        localStorage.getItem('csxl.developer.' + profile.id) === 'true'
    );
    this.profileSignal.set(profile);
    this.profileSubject.next(profile);
  }

  put(profile: Profile) {
    return this.http
      .put<PersonalProfile>('/api/profile', profile)
      .pipe(tap((profile) => this.setProfile(profile)));
  }

  search(query: string) {
    let encodedQuery = encodeURIComponent(query);
    return this.http.get<Profile[]>(`/api/user?q=${encodedQuery}`);
  }

  getGitHubOAuthLoginURL(): Observable<string> {
    return this.http.get<string>('/oauth/github_oauth_login_url');
  }

  unlinkGitHub() {
    return this.http.delete('/oauth/github');
  }

  getByOnyen(onyen: string): Observable<PublicProfile> {
    return this.http.get<PublicProfile>(`/api/user/${onyen}`);
  }
}
