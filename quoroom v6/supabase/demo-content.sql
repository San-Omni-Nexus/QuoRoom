-- OPTIONAL demo content: one sample course (Computer Engineering, Year 2,
-- "Circuit Theory (sample)") with 6 topics and 14 approved questions, so you can
-- try a quiz before uploading real files. Delete the course on the admin side
-- (Programmes & courses) when you no longer need it.
do $$
declare v_prog uuid; v_course uuid; t uuid[] := '{}'; v_t uuid; i int;
begin
  select id into v_prog from public.programmes where name = 'Computer Engineering';
  if v_prog is null then raise exception 'Run seed.sql first'; end if;
  insert into public.courses (programme_id, year, name, credit_hours, semester)
    values (v_prog, 2, 'Circuit Theory (sample)', 4, 1) returning id into v_course;
  insert into public.topics (course_id, position, name) values (v_course, 1, 'Basic quantities and Ohm’s law') returning id into v_t; t := t || v_t;
  insert into public.topics (course_id, position, name) values (v_course, 2, 'Kirchhoff’s laws') returning id into v_t; t := t || v_t;
  insert into public.topics (course_id, position, name) values (v_course, 3, 'Series and parallel circuits') returning id into v_t; t := t || v_t;
  insert into public.topics (course_id, position, name) values (v_course, 4, 'Nodal analysis') returning id into v_t; t := t || v_t;
  insert into public.topics (course_id, position, name) values (v_course, 5, 'Mesh analysis') returning id into v_t; t := t || v_t;
  insert into public.topics (course_id, position, name) values (v_course, 6, 'Thévenin and Norton') returning id into v_t; t := t || v_t;
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[1], 'What is the unit of electrical resistance?', array['Volt', 'Ampere', 'Ohm', 'Watt'], 2, 'Resistance is measured in ohms (Ω).', 'Weeks 1-3 slides.pdf, slide 4', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[1], 'A 10 Ω resistor carries 2 A. What is the voltage across it?', array['5 V', '12 V', '20 V', '0.2 V'], 2, 'V = IR = 2 × 10 = 20 V.', 'Weeks 1-3 slides.pdf, slide 9', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[1], 'Power dissipated in a resistor can be written as:', array['P = V/I', 'P = I²R', 'P = R/I', 'P = V²I'], 1, 'P = VI and V = IR, so P = I²R.', 'Textbook chapters 2-4 (scanned).pdf, p. 38', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[2], 'Kirchhoff’s voltage law states that around any closed loop:', array['Currents sum to zero', 'Voltages sum to zero', 'Resistance is constant', 'Power is conserved only in resistors'], 1, 'KVL: the algebraic sum of voltages around a closed loop is zero.', 'Weeks 1-3 slides.pdf, slide 21', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[2], 'Currents of 3 A and 2 A enter a node. One other branch leaves it. What current leaves?', array['1 A', '5 A', '6 A', '0 A'], 1, 'KCL: current in equals current out, 3 + 2 = 5 A.', 'End of semester past questions.pdf, Q2', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[3], 'Three 4 Ω resistors in series have an equivalent resistance of:', array['12 Ω', '4 Ω', '1.33 Ω', '8 Ω'], 0, 'Series resistances add: 4 + 4 + 4 = 12 Ω.', 'Weeks 1-3 slides.pdf, slide 30', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[3], 'In a parallel circuit, which quantity is the same across every branch?', array['Current', 'Resistance', 'Voltage', 'Power'], 2, 'Parallel branches share the same two nodes, so the same voltage.', 'Weeks 1-3 slides.pdf, slide 33', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[4], 'Nodal analysis is based mainly on which law?', array['KVL', 'KCL', 'Lenz’s law', 'Faraday’s law'], 1, 'Nodal analysis writes KCL at each non-reference node.', 'Weeks 4-6 slides.pptx, slide 5', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[4], 'A circuit has 4 nodes. How many nodal equations are needed?', array['4', '3', '2', '5'], 1, 'One node is the reference, so n − 1 = 3 equations.', 'Weeks 4-6 slides.pptx, slide 7', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[5], 'Mesh analysis can be applied directly only to circuits that are:', array['Planar', 'Non-linear', 'AC only', 'Purely capacitive'], 0, 'Meshes are defined for planar circuits (no crossing branches).', 'Weeks 4-6 slides.pptx, slide 12', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[5], 'In mesh analysis the unknowns you solve for are:', array['Node voltages', 'Mesh currents', 'Branch resistances', 'Source powers'], 1, 'Each mesh is given a current, and KVL equations solve for them.', 'Weeks 4-6 slides.pptx, slide 13', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[6], 'To find the Thévenin resistance, independent voltage sources are:', array['Left in place', 'Replaced with short circuits', 'Replaced with open circuits', 'Doubled'], 1, 'Independent voltage sources are set to zero, which is a short circuit.', 'Weeks 4-6 slides.pptx, slide 24', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[6], 'A Norton equivalent has I_N = 2 A and R_N = 5 Ω. What is V_th?', array['2.5 V', '7 V', '10 V', '0.4 V'], 2, 'V_th = I_N × R_N = 2 × 5 = 10 V.', 'End of semester past questions.pdf, Q9', 'approved');
  insert into public.questions (course_id, topic_id, question, options, answer, explanation, source, state) values (v_course, t[5], 'Mesh analysis applies Kirchhoff’s voltage law around each:', array['Node', 'Independent loop', 'Branch', 'Source'], 1, 'Each mesh equation is KVL around an independent loop.', 'Weeks 4-6 slides.pptx, slide 14', 'approved');
  insert into public.events (date, title, type) values
    ('2026-10-19', 'First semester lectures begin (sample)', 'Semester'),
    ('2026-12-14', 'Mid-semester exams week (sample)', 'Exams'),
    ('2027-01-11', 'Second semester lectures begin (sample)', 'Semester');
end $$;
