/**
 * The Applications Routing Module holds all of the routes that are children
 * to the path /apply/...
 *
 * @author Ajay Gandecha <agandecha@unc.edu>
 * @copyright 2024
 * @license MIT
 */

import { inject, NgModule } from '@angular/core';
import { Router, RouterModule, Routes } from '@angular/router';
import { ApplicationFormComponent } from './form/application-form.component';

const routes: Routes = [
  {
    path: 'offers',
    pathMatch: 'full',
    redirectTo: ({ queryParams, fragment }) =>
      inject(Router).createUrlTree(['/profile/ta-offers'], {
        queryParams,
        fragment: fragment ?? undefined
      })
  },
  ApplicationFormComponent.Route
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class ApplicationsRoutingModule {}
