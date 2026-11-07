import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './app/AppShell';
import { RequireUser } from './app/RequireUser';
import { TodayPage } from './pages/TodayPage';
import { ProgressPage } from './pages/PlaceholderPages';
import { TrainingPage } from './pages/TrainingPage';
import { WorkoutPage } from './pages/WorkoutPage';
import { ExercisePage } from './pages/ExercisePage';
import { NutritionPage } from './pages/NutritionPage';
import { ProfilePage } from './pages/ProfilePage';
import { OnboardingPage } from './pages/OnboardingPage';
import { initTheme } from './ui/theme';
import { ready } from './app/services';
import './ui/styles.css';
import './ui/nutrition.css';
import './ui/training.css';

initTheme();

// Справочники (продукты, упражнения) загружаются при первом запуске до показа интерфейса:
// иначе первая запись пользователя ждала бы окончания загрузки (найдено на этапе 4).
void ready.then(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="onboarding" element={<OnboardingPage />} />
        <Route
          element={
            <RequireUser>
              <AppShell />
            </RequireUser>
          }
        >
          <Route index element={<TodayPage />} />
          <Route path="nutrition" element={<NutritionPage />} />
          <Route path="training" element={<TrainingPage />} />
          <Route path="training/workout/:id" element={<WorkoutPage />} />
          <Route path="training/exercise/:id" element={<ExercisePage />} />
          <Route path="progress" element={<ProgressPage />} />
          <Route path="profile" element={<ProfilePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  </StrictMode>,
));
