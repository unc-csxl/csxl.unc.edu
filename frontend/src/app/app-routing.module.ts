import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AppTitleStrategy } from './app-title.strategy';
import { GateComponent } from './gate/gate.component';
import { HomeComponent } from './home/home.component';
import { AboutComponent } from './about/about.component';
import { NavigationComponent } from './navigation/navigation.component';

const navigationRoutes: Routes = [
  HomeComponent.Route,
  AboutComponent.Route,
  {
    path: 'developer',
    title: 'Developer',
    loadComponent: () =>
      import('./oauth/developer.component').then((m) => m.DeveloperComponent)
  },
  {
    path: 'connected-apps',
    title: 'Connected apps',
    loadComponent: () =>
      import('./oauth/connected.component').then((m) => m.ConnectedComponent)
  },
  {
    path: 'coworking',
    title: 'Cowork in the XL',
    loadChildren: () =>
      import('./coworking/coworking.module').then((m) => m.CoworkingModule)
  },
  {
    path: 'profile',
    title: 'Profile',
    loadChildren: () =>
      import('./profile/profile.module').then((m) => m.ProfileModule)
  },
  {
    path: 'academics',
    title: 'Academics',
    loadChildren: () =>
      import('./academics/academics.module').then((m) => m.AcademicsModule)
  },
  {
    path: 'admin',
    title: 'Admin',
    loadChildren: () =>
      import('./admin/admin.module').then((m) => m.AdminModule)
  },
  {
    path: 'organizations',
    title: 'CS Organizations',
    loadChildren: () =>
      import('./organization/organization.module').then(
        (m) => m.OrganizationModule
      )
  },
  {
    path: 'events',
    title: 'Experimental',
    loadChildren: () =>
      import('./event/event.module').then((m) => m.EventModule)
  },
  {
    path: '',
    title: 'My Courses',
    loadChildren: () =>
      import('./my-courses/my-courses.module').then((m) => m.MyCoursesModule)
  },
  {
    path: '',
    title: 'My Courses',
    loadChildren: () =>
      import('./my-courses/my-courses.module').then((m) => m.MyCoursesModule)
  },
  {
    path: 'hiring',
    title: 'Hiring',
    loadChildren: () =>
      import('./hiring/hiring.module').then((m) => m.HiringModule)
  },
  {
    path: 'welcome',
    title: 'Welcome to the CSXL',
    loadChildren: () =>
      import('./welcome/welcome.module').then((m) => m.WelcomeModule)
  },
  {
    path: 'article',
    title: 'Articles',
    loadChildren: () => import('./news/news.module').then((m) => m.NewsModule)
  },
  {
    path: 'apply',
    title: 'Applications',
    loadChildren: () =>
      import('./applications/applications.module').then(
        (m) => m.ApplicationsModule
      )
  }
];

// Keep sign-in handoffs and signage outside the navigation layout, even
// while lazy routes and the signed-in profile are loading.
const routes: Routes = [
  GateComponent.Route,
  {
    path: 'connect/:step',
    title: 'Sign in with CSXL',
    loadComponent: () =>
      import('./oauth/connect.component').then((m) => m.ConnectComponent)
  },
  {
    path: 'signage',
    title: 'XL Signage',
    loadChildren: () =>
      import('./signage/signage.module').then((m) => m.SignageModule)
  },
  { path: '', component: NavigationComponent, children: navigationRoutes }
];

@NgModule({
  imports: [
    RouterModule.forRoot(routes, {
      scrollPositionRestoration: 'enabled',
      anchorScrolling: 'enabled'
    })
  ],
  exports: [RouterModule],
  providers: [AppTitleStrategy.Provider]
})
export class AppRoutingModule {}
