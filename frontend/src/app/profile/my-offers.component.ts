import { Component, computed, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { ProfileService } from './profile.service';
import { WorkspaceComponent } from '../hiring/offers/workspace.component';

@Component({
  selector: 'app-my-ta-offers',
  imports: [WorkspaceComponent, MatButtonModule],
  template: `
    @if (profile.profile()?.id) {
      <hiring-workspace mode="student" [focusOffer]="offer()" />
    } @else {
      <h2>My TA offers</h2>
      <a mat-flat-button [href]="signInUrl()">Sign in to view your offers</a>
    }
  `
})
export class MyOffersComponent {
  protected profile = inject(ProfileService);
  protected offer = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((params) => Number(params.get('offer'))),
      map((id) => (Number.isSafeInteger(id) && id > 0 ? id : 0))
    ),
    { initialValue: 0 }
  );
  protected signInUrl = computed(() => {
    const id = this.offer();
    const path = id ? '/profile/ta-offers?offer=' + id : '/profile/ta-offers';
    return '/auth?continue_to=' + encodeURIComponent(path);
  });
}
