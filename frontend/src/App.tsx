import { lazy, Suspense } from "react";
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useSearchParams,
} from "react-router";
import { WorkspaceLayout } from "@/components/layout/WorkspaceLayout";
import { Skeleton } from "@/components/ui/skeleton";

const CoursesPage = lazy(() =>
  import("@/pages/CoursesPage").then(({ CoursesPage }) => ({
    default: CoursesPage,
  })),
);

const CoursePage = lazy(() =>
  import("@/pages/StudyPages").then(({ CoursePage }) => ({
    default: CoursePage,
  })),
);
const PreparationPage = lazy(() =>
  import("@/pages/StudyPages").then(({ PreparationPage }) => ({
    default: PreparationPage,
  })),
);
const CtSetup = lazy(() =>
  import("@/features/ct-preparation/CtSetup").then(({ CtSetup }) => ({
    default: CtSetup,
  })),
);
const CtPlanPage = lazy(() =>
  import("@/features/ct-preparation/CtPlanPage").then(({ CtPlanPage }) => ({
    default: CtPlanPage,
  })),
);
const SavedCtPlansPage = lazy(() =>
  import("@/features/ct-preparation/SavedCtPlans").then(
    ({ SavedCtPlansPage }) => ({ default: SavedCtPlansPage }),
  ),
);
const NotFoundPage = lazy(() =>
  import("@/pages/StudyPages").then(({ NotFoundPage }) => ({
    default: NotFoundPage,
  })),
);

const DesignSystem = import.meta.env.DEV
  ? lazy(() => import("@/pages/DesignSystemPage"))
  : null;

function IndexRoute() {
  const location = useLocation();
  const [params] = useSearchParams();
  return (
    <Navigate
      to={
        params.has("course") && params.has("document")
          ? "/ct" + location.search
          : "/courses"
      }
      replace
    />
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<WorkspaceLayout />}>
        <Route index element={<IndexRoute />} />
        <Route
          path="courses"
          element={
            <Suspense
              fallback={
                <div
                  role="status"
                  aria-label="Loading My Courses"
                  className="p-6"
                >
                  <Skeleton className="h-8 w-40" />
                </div>
              }
            >
              <CoursesPage />
            </Suspense>
          }
        />
        <Route path="courses/:courseId/:section?" element={<CoursePage />} />
        <Route path="ct" element={<CtSetup />} />
        <Route path="ct/plans" element={<SavedCtPlansPage />} />
        <Route path="ct/plans/:planId" element={<CtPlanPage />} />
        <Route path="final" element={<PreparationPage />} />
        {DesignSystem && (
          <Route
            path="dev/design-system"
            element={
              <Suspense fallback={<Skeleton className="m-5 h-8 w-40" />}>
                <DesignSystem />
              </Suspense>
            }
          />
        )}
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
