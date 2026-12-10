from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from .fotos import FotoView, MiFotoView
from .views import (
    ChangePasswordView,
    IngresoView,
    InstalacionAppView,
    LoginView,
    LogoutView,
    MeView,
    MicrosoftLoginView,
    MiDiaView,
    MiEquipoView,
    PreferencesView,
    VerifyPasswordView,
)

app_name = 'auth'

urlpatterns = [
    path('login', LoginView.as_view(), name='login'),
    path('ingreso', IngresoView.as_view(), name='ingreso'),
    path('microsoft', MicrosoftLoginView.as_view(), name='microsoft'),
    path('me', MeView.as_view(), name='me'),
    path('me/foto', MiFotoView.as_view(), name='me-foto'),
    path('me/equipo', MiEquipoView.as_view(), name='me-equipo'),
    path('me/dia', MiDiaView.as_view(), name='me-dia'),
    path('fotos/<str:firma>', FotoView.as_view(), name='foto'),
    path('preferences', PreferencesView.as_view(), name='preferences'),
    path('instalacion-app', InstalacionAppView.as_view(), name='instalacion-app'),
    path('logout', LogoutView.as_view(), name='logout'),
    path('verify-password', VerifyPasswordView.as_view(), name='verify-password'),
    path('change-password', ChangePasswordView.as_view(), name='change-password'),
    path('refresh', TokenRefreshView.as_view(), name='refresh'),
]
