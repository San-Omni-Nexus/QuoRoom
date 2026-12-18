-- QuoRoom starting data: KNUST colleges and programmes.
-- Run after the migration (SQL Editor > New query > paste > Run).
-- This list is a draft. Fix names or years later on the admin side
-- (Programmes & courses), or edit here before running.
-- Programmes not listed in the 6-year group run 4 years.

insert into public.colleges (id, name, position) values
  ('canr', 'Agriculture and Natural Resources (CANR)', 1),
  ('cabe', 'Art and Built Environment (CABE)', 2),
  ('coe', 'Engineering (CoE)', 3),
  ('chs', 'Health Sciences (CHS)', 4),
  ('cohss', 'Humanities and Social Sciences (CoHSS)', 5),
  ('cos', 'Science (CoS)', 6)
on conflict (id) do nothing;

insert into public.programmes (college_id, name, years)
select c, p, case when p in ('Medicine', 'Dental Surgery', 'Pharmacy') then 6 else 4 end
from (values
  ('canr', 'Agriculture'),
  ('canr', 'Agribusiness Management'),
  ('canr', 'Aquaculture and Water Resources Mgt'),
  ('canr', 'Dairy and Meat Science'),
  ('canr', 'Forest Resources Technology'),
  ('canr', 'Landscape Design and Management'),
  ('canr', 'Natural Resources Management'),
  ('canr', 'Packaging Technology'),
  ('cabe', 'Architecture'),
  ('cabe', 'Communication Design'),
  ('cabe', 'Construction Technology and Mgt'),
  ('cabe', 'Development Planning'),
  ('cabe', 'Fashion Design'),
  ('cabe', 'Industrial Art'),
  ('cabe', 'Land Economy'),
  ('cabe', 'Publishing Studies'),
  ('cabe', 'Quantity Surveying'),
  ('cabe', 'Real Estate'),
  ('coe', 'Aerospace Engineering'),
  ('coe', 'Agricultural Engineering'),
  ('coe', 'Biomedical Engineering'),
  ('coe', 'Chemical Engineering'),
  ('coe', 'Civil Engineering'),
  ('coe', 'Computer Engineering'),
  ('coe', 'Electrical and Electronic Engineering'),
  ('coe', 'Geological Engineering'),
  ('coe', 'Geomatic Engineering'),
  ('coe', 'Materials Engineering'),
  ('coe', 'Mechanical Engineering'),
  ('coe', 'Petroleum Engineering'),
  ('coe', 'Telecommunication Engineering'),
  ('chs', 'Dental Surgery'),
  ('chs', 'Human Biology'),
  ('chs', 'Medical Laboratory Science'),
  ('chs', 'Medicine'),
  ('chs', 'Midwifery'),
  ('chs', 'Nursing'),
  ('chs', 'Pharmacy'),
  ('chs', 'Physician Assistantship'),
  ('chs', 'Sports and Exercise Science'),
  ('cohss', 'Accounting'),
  ('cohss', 'Business Administration'),
  ('cohss', 'Economics'),
  ('cohss', 'English'),
  ('cohss', 'French'),
  ('cohss', 'Geography and Rural Development'),
  ('cohss', 'History'),
  ('cohss', 'Law'),
  ('cohss', 'Media and Communication'),
  ('cohss', 'Political Studies'),
  ('cohss', 'Religious Studies'),
  ('cohss', 'Social Work'),
  ('cohss', 'Sociology'),
  ('cos', 'Actuarial Science'),
  ('cos', 'Biochemistry'),
  ('cos', 'Biological Science'),
  ('cos', 'Chemistry'),
  ('cos', 'Computer Science'),
  ('cos', 'Environmental Science'),
  ('cos', 'Food Science and Technology'),
  ('cos', 'Mathematics'),
  ('cos', 'Meteorology and Climate Science'),
  ('cos', 'Physics'),
  ('cos', 'Statistics')
) as v(c, p)
on conflict (name) do nothing;
