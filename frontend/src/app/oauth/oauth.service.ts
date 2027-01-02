import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HANDLE_ERRORS_LOCALLY } from '../navigation/http-request.interceptor';

export interface AppForm {
  name: string;
  description: string;
  kind: 'server' | 'browser';
  redirect_uris: string[];
}
export interface Application extends AppForm {
  client_id: string;
}
export interface Credentials {
  app: Application;
  secret: string | null;
}
export interface Consent {
  app: Application;
  owner: string;
  callback: string;
}
export interface Connections {
  apps: { client_id: string; name: string }[];
  next: string | null;
}
interface Redirect {
  redirect_to: string;
}

@Injectable({ providedIn: 'root' })
export class OAuthService {
  private http = inject(HttpClient);
  private request<T>(method: string, path: string, body?: object): Promise<T> {
    return firstValueFrom(
      this.http.request<T>(method, '/api/oidc/' + path, {
        body,
        context: new HttpContext().set(HANDLE_ERRORS_LOCALLY, true)
      })
    );
  }
  list(): Promise<Application[]> {
    return this.request<Application[]>('GET', 'apps');
  }
  create(data: AppForm): Promise<Credentials> {
    return this.request<Credentials>('POST', 'apps', data);
  }
  edit(id: string, data: AppForm): Promise<Application> {
    return this.request<Application>('PUT', 'apps/' + id, data);
  }
  reset(id: string): Promise<Credentials> {
    return this.request<Credentials>('POST', 'apps/' + id + '/secret');
  }
  remove(id: string): Promise<void> {
    return this.request<void>('DELETE', 'apps/' + id);
  }
  login(challenge: string): Promise<Redirect> {
    return this.request<Redirect>('POST', 'login', { challenge });
  }
  inspect(challenge: string): Promise<Consent | Redirect> {
    return this.request<Consent | Redirect>('POST', 'consent', { challenge });
  }
  decide(
    challenge: string,
    presented: Consent,
    user_id: number,
    allow: boolean
  ): Promise<Redirect> {
    return this.request<Redirect>('POST', 'decision', {
      challenge,
      presented,
      user_id,
      allow
    });
  }
  connections(page: string): Promise<Connections> {
    return this.request<Connections>(
      'GET',
      'connections?page=' + encodeURIComponent(page)
    );
  }
  revoke(id: string): Promise<void> {
    return this.request<void>('DELETE', 'connections/' + id);
  }
}
