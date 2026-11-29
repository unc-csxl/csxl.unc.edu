import { Injectable } from '@angular/core';
import {
  HttpRequest,
  HttpHandler,
  HttpEvent,
  HttpInterceptor,
  HttpResponse,
  HttpErrorResponse
} from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import { NavigationService } from './navigation.service';
import { AuthenticationService } from '../authentication.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';

export function isPermissionDenied(error: HttpErrorResponse): boolean {
  return (
    error.status === 403 &&
    error.headers.get('X-CSXL-Permission-Denied') === 'true'
  );
}

@Injectable({
  providedIn: 'root'
})
export class HttpRequestInterceptor implements HttpInterceptor {
  constructor(
    private navigationService: NavigationService,
    private authService: AuthenticationService,
    private router: Router,
    private snackBar: MatSnackBar
  ) {}

  intercept(
    request: HttpRequest<any>,
    next: HttpHandler
  ): Observable<HttpEvent<any>> {
    if (request.method === 'GET') {
      this.navigationService.setLoading(true);
    } else {
      this.navigationService.setSending(true);
    }

    return next.handle(request).pipe(
      catchError((e) => {
        if (request.method === 'GET') {
          this.navigationService.setLoading(false);
        } else {
          this.navigationService.setSending(false);
        }
        if (e instanceof HttpErrorResponse) {
          if (e.status === 401) {
            this.authService.signOut();
          } else {
            if (isPermissionDenied(e)) {
              this.snackBar.open(
                'You do not have permission to access this resource.',
                'Dismiss',
                { duration: 8000 }
              );
              void this.router.navigateByUrl('/', { replaceUrl: true });
            } else if (
              e.status === 403 &&
              ['POST', 'PUT', 'PATCH'].includes(request.method)
            ) {
              this.navigationService.forbiddenSaveError();
            }
            throw e;
          }
        }
        return of(e);
      }),
      tap((e) => {
        if (e instanceof HttpResponse) {
          if (request.method === 'GET') {
            this.navigationService.setLoading(false);
          } else {
            this.navigationService.setSending(false);
          }
        }
      })
    );
  }
}
