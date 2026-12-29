// Offline build and browser test only. Rely on locally installed fallback fonts.
module.exports = {
  "https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap":
    "@font-face {font-family: 'Be Vietnam Pro';src:local('Arial')}",
  "https://fonts.googleapis.com/css2?family=Montserrat:wght@100..900&display=swap":
    "@font-face {font-family: 'Montserrat';src:local('Arial')}",
};
