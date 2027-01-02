import { Component, inject } from '@angular/core';
import {
  ActivatedRoute,
  NavigationEnd,
  ResolveFn,
  Router
} from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter } from 'rxjs';
import { TabLink } from '../../shared/tab-container/tab-container.widget';

export interface HiringNavigation {
  can_view_preferences: boolean;
  has_assignments: boolean;
  has_active: boolean;
  roster: {
    title: string;
    term_name: string;
    uses_offers: boolean;
    staffing: {
      enrollment: number;
      undergraduate: number;
      graduate: number;
    } | null;
  } | null;
}
export const courseHiringNavigation: ResolveFn<HiringNavigation> = (route) =>
  inject(HttpClient).get<HiringNavigation>(
    '/api/hiring/course/' + route.paramMap.get('courseSiteId') + '/navigation'
  );

@Component({
  selector: 'app-hiring-page',
  templateUrl: './hiring-page.component.html',
  styleUrl: './hiring-page.component.css',
  standalone: false
})
export class HiringPageComponent {
  links: TabLink[] = [];
  constructor(
    private route: ActivatedRoute,
    private router: Router
  ) {
    router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed()
      )
      .subscribe(() => this.update());
    // On a direct URL the navigation layout can create this outlet after
    // NavigationEnd. Select the default tab now if navigation already finished.
    this.update(router.currentNavigation() === null);
  }
  private update(navigate = true) {
    const nav: HiringNavigation = this.route.snapshot.data['hiringNavigation'];
    const base = '/hiring/' + this.route.snapshot.paramMap.get('courseSiteId');
    const preferences = {
      label: 'Preferences',
      path: base + '/preferences',
      icon: 'format_list_numbered'
    };
    const assignments = {
      label: 'Assignments',
      path: base + '/assignments',
      icon: 'assignment'
    };
    if (!nav.roster) {
      this.links = [preferences];
    } else if (!nav.can_view_preferences) {
      this.links = [assignments];
    } else {
      this.links = nav.has_assignments
        ? [assignments, preferences]
        : [preferences, assignments];
    }
    const child = this.route.snapshot.firstChild?.routeConfig?.path;
    if (
      navigate &&
      !this.links.some((link) => link.path === base + '/' + child)
    )
      void this.router.navigateByUrl(this.links[0].path, { replaceUrl: true });
  }
}
